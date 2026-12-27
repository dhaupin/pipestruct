import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertDecision } from './contract.mjs';
import { PERMISSION } from './fabric.mjs';
import { normalizeEvent, runPipe } from './harness.mjs';
import { LAYER } from './layers.mjs';
import { payloadJson, readJsonFile, assertOptions, isRefusal, pathExists, refuse, errorText, show } from './refusals.mjs';
import { assertModuleEntry, assertSurface, confineEntry } from './surface.mjs';

const CHILD = join(dirname(fileURLToPath(import.meta.url)), 'worker-child.mjs');

// The child is a capability boundary, and a child that inherits the parent's
// environment inherits every credential the parent holds. The protocol says a
// pack never receives a token; `process.env` was the door that said otherwise.
// These names are enough for a runtime to find its interpreter, its home and
// its temporary directory, and nothing else is forwarded.
const CHILD_ENV = Object.freeze([
  'PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP',
  'SystemRoot', 'WINDIR', 'COMSPEC',
]);

function childEnv() {
  const env = {};
  for (const key of CHILD_ENV) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

function copyEventList(events, where) {
  if (!Array.isArray(events)) refuse('bad_event', `${where} needs a list of events`);
  let length;
  try {
    length = events.length;
  } catch (error) {
    refuse('bad_event', `${where} event list could not be read: ${errorText(error)}`);
  }
  if (!Number.isInteger(length) || length < 0) {
    refuse('bad_event', `${where} event list has no length`);
  }
  const copy = [];
  for (let index = 0; index < length; index += 1) {
    try {
      // A sparse list has a slot that map skips, so the child would be asked
      // fewer questions than the caller thinks it handed over.
      if (!(index in events)) refuse('bad_event', `${where} event list has an empty slot at ${index}`);
      copy.push(events[index]);
    } catch (error) {
      if (isRefusal(error)) throw error;
      refuse('bad_event', `${where} event list could not be read: ${errorText(error)}`);
    }
  }
  return copy;
}

function assertWorkerOptions({ timeoutMs, maxBuffer, guard, fabric, traveler }) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) refuse('bad_usage', 'a worker timeout is a positive whole number of milliseconds, because zero disables the timeout');
  if (!Number.isInteger(maxBuffer) || maxBuffer < 1) refuse('bad_usage', 'a worker buffer is a positive whole number of bytes');
  if (guard !== null && typeof guard !== 'function') refuse('bad_usage', 'a worker guard is a function');
  if (fabric !== null && (typeof fabric !== 'object' || Array.isArray(fabric))) refuse('bad_usage', 'a worker fabric is an object');
  if (traveler !== null) {
    if (typeof traveler !== 'object') refuse('unknown_traveler', 'a worker traveler handle names its id');
    let id;
    try {
      id = traveler.id;
    } catch (error) {
      refuse('unknown_traveler', `a worker traveler id could not be read: ${errorText(error)}`);
    }
    if (typeof id !== 'string' || id.length === 0) {
      refuse('unknown_traveler', 'a worker traveler handle names its id');
    }
  }
}

// The traveler is extension code, so `assert` is read once and called through
// that copy. Reading it at validation and again at the gate let a stateful
// getter show a function to the check and throw at the call.
function assertTravelerDecide(traveler, name) {
  if (!traveler) refuse('unknown_traveler', `pipe ${name} needs a traveler`);
  let assert;
  try {
    assert = traveler.assert;
  } catch (error) {
    refuse('unknown_traveler', `a worker traveler assert could not be read: ${errorText(error)}`);
  }
  if (typeof assert !== 'function') {
    refuse('unknown_traveler', 'a worker traveler under a fabric has assert()');
  }
  try {
    assert.call(traveler, PERMISSION.DECIDE, `pipe:${name}`);
  } catch (error) {
    if (isRefusal(error)) throw error;
    refuse('unknown_traveler', `a worker traveler assert failed: ${errorText(error)}`);
  }
}

// The init message is the child's whole authority, so its permissions are
// copied once. Reading the handle at validation and again at the init let a
// stateful getter show a permitted list to the gate and an empty one to the
// child, which then decided with a role the parent never approved.
function workerPermissions(traveler) {
  if (!traveler) return Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]);
  let permissions;
  try {
    permissions = traveler.permissions;
  } catch (error) {
    refuse('unknown_traveler', `a worker traveler permissions could not be read: ${errorText(error)}`);
  }
  if (permissions === undefined) return Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]);
  if (!Array.isArray(permissions)) {
    refuse('unknown_traveler', 'a worker traveler permissions is a list of names');
  }
  // `some` skips a hole in a sparse array, so a list with an empty slot passed
  // the shape check and arrived at the child as `null`. Copy first, then judge
  // the copy, because the copy is what the init message carries.
  let copied;
  try {
    copied = [...permissions];
  } catch (error) {
    refuse('unknown_traveler', `a worker traveler permissions could not be read: ${errorText(error)}`);
  }
  if (copied.some((permission) => typeof permission !== 'string' || permission.length === 0)) {
    refuse('unknown_traveler', 'a worker traveler permissions is a list of names');
  }
  return Object.freeze(copied);
}

// Run a pack out of process. The registry gate happens before the process
// exists, so a pack the registry does not allow never starts, and the child is
// handed a role and the rules it may use rather than the ability to declare
// them for itself.
//
// This is a capability boundary and not a memory sandbox: the child is another
// Node process under the same user, so it can read what that user can read.
// What it cannot do is reach the frame's state, budget, trace or rendering,
// because none of them are in its process and none of them are in the protocol.
export function runWorker(options = {}) {
  const {
    packDir,
    events,
    rendering,
    budget,
    tier = 'private',
    at = 0,
    fabric = null,
    traveler = null,
    timeoutMs = 5000,
    maxBuffer = 8 * 1024 * 1024,
    guard = null,
    mode = 'live',
  } = assertOptions(options, 'runWorker');
  if (typeof packDir !== 'string' || packDir.length === 0) refuse('bad_manifest', 'runWorker needs a pack directory');
  const list = copyEventList(events, 'runWorker');
  assertWorkerOptions({ timeoutMs, maxBuffer, guard, fabric, traveler });
  const permissions = workerPermissions(traveler);
  const manifestPath = join(packDir, 'pack.json');
  if (!pathExists(manifestPath)) refuse('bad_manifest', `${packDir} has no pack.json`);
  const manifest = readJsonFile(manifestPath, 'bad_manifest', { noFollow: true }).value;
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    refuse('bad_pack', `${manifestPath}: pack.json is not an object`);
  }
  const name = manifest.name;
  // A nameless manifest used to surface as `undefined announced itself as p`,
  // which sends the reader to the child instead of to the file that is wrong.
  if (typeof name !== 'string' || name.length === 0) {
    refuse('bad_pack', `${manifestPath}: no name`);
  }
  const entry = confineEntry(packDir, manifest.entry);
  if (!existsSync(entry)) refuse('missing_entry', `${name}: ${manifest.entry}`);
  assertModuleEntry(entry);

  // The surface is read here, in the parent, before the child is spawned: the
  // child's job is to import one pack and answer, so it is the parent that
  // decides whether that import may happen at all. A foreign worker is not
  // scanned, because a process that is not Node is bounded by the wire rather
  // than by a rule about imports.
  assertSurface(entry, { name });

  if (fabric) assertTravelerDecide(traveler, name);

  // The child decides on the event the frame records, not on whatever the
  // caller wrote. Normalize before the wire, because a pack in another process
  // cannot be handed a different event than the same pack would see in process.
  const normalized = list.map(normalizeEvent);
  const decisions = exchange({
    command: [process.execPath, CHILD, entry],
    init: {
      kind: 'init',
      worker: 1,
      role: LAYER.PACKS,
      permissions,
      pack: entry,
    },
    events: normalized,
    name,
    timeoutMs,
    maxBuffer,
  });

  return settle({ name, decisions, events: normalized, rendering, budget, tier, at, fabric, traveler, guard, mode });
}

// The wire, shared by this repository's own child and any other executable that
// speaks it (`spec/worker.md`). Everything that makes a decision consequential
// stays here: the child is asked one question per event and its answers are
// checked before they are allowed to mean anything.
function exchange({ command, init, events, name, timeoutMs, maxBuffer, cwd = null }) {
  const input = [
    JSON.stringify(init),
    ...events.map((event) => payloadJson({ kind: 'event', event }, { id: event?.id ?? 'an event', where: 'the worker wire' })),
  ].join('\n');

  const [program, ...argv] = command;
  const result = spawnSync(program, argv, {
    input,
    timeout: timeoutMs,
    maxBuffer,
    encoding: 'utf8',
    env: childEnv(),
    // A command like ["python3", "worker.py"] names a file beside the manifest.
    // Without this the child looked for it in whatever directory the caller
    // happened to be in, which is not a property of the pack.
    cwd: cwd ?? undefined,
  });

  if (result.error?.code === 'ETIMEDOUT') refuse('worker_timeout', `${name} exceeded ${timeoutMs}ms`);
  if (result.error) refuse('worker_failed', `${name}: ${errorText(result.error)}`);
  if (result.status !== 0 && !(result.stdout ?? '').trim()) {
    // A child that dies with only whitespace on stdout has said nothing. The
    // truthiness test treated the newline as output and reported a wire
    // violation where the run had simply failed.
    refuse('worker_failed', `${name}: exit ${result.status} ${result.stderr?.slice(0, 400) ?? ''}`.trim());
  }

  // The wire is newline-delimited JSON objects. A line that parses but is a
  // number, a string, an array or null is not a message, and reading `.kind` off
  // it would throw a TypeError out of the parent instead of refusing the wire.
  const messages = result.stdout
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        return refuse('worker_protocol', `${name}: unparseable line from the worker`);
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        refuse('worker_protocol', `${name}: ${line.slice(0, 80)} is not a message`);
      }
      return parsed;
    });

  // `ready` is first, not merely present. A decision that arrives before the
  // child has said who it is was not made by the pack the registry approved,
  // and finding `ready` later let that ordering pass unexamined.
  const ready = messages[0];
  if (!ready || ready.kind !== 'ready') {
    // A refusal is the child's startup answer only when it is the first
    // message. Searching the whole stream honoured a refusal that arrived
    // after a decision, which let a child decide before it said who it was
    // and still pick the code the parent reported.
    if (ready && ready.kind === 'refused') refuse(ready.code, ready.detail);
    refuse('worker_protocol', `${name} did not start with ready`);
  }
  // The contract marker is a version, not a decoration: a child that speaks a
  // different wire is refused rather than guessed at.
  if (ready.worker !== 1) {
    refuse('worker_protocol', `${name} speaks worker ${show(ready.worker ?? 'nothing')}, not 1`);
  }
  // The manifest names the pipe and the registry granted that name, so a worker
  // that claims to be something else is not the pack that was allowed.
  // An absent or empty id is not agreement. The truthiness check let a child
  // announce nothing and still be treated as the pack the manifest named.
  if (!Object.hasOwn(ready, 'id') || ready.id !== name) {
    const announced = typeof ready.id === 'string' ? ready.id : show(ready.id ?? 'nothing');
    refuse('worker_mismatch', `${name} announced itself as ${announced}`);
  }

  // After ready the wire has three words. An unknown kind used to be ignored,
  // which let a child ship a second ready or a private message the contract
  // does not define while the parent reported a clean run. Nothing may follow
  // done either, because done is the end of the answer stream.
  let done = false;
  for (const message of messages.slice(1)) {
    // A foreign child can write `null` or a bare value on a line. Reading
    // `.kind` on null was the parent stack this wire exists to convert.
    if (message === null || typeof message !== 'object' || Array.isArray(message)) {
      refuse('worker_protocol', `${name}: a worker message is an object, got ${show(message)}`);
    }
    if (message.kind === 'done') {
      if (done) refuse('worker_protocol', `${name}: done twice`);
      done = true;
      continue;
    }
    if (done) refuse('worker_protocol', `${name}: ${show(message.kind)} after done`);
    if (message.kind !== 'decided' && message.kind !== 'refused') {
      refuse('worker_protocol', `${name}: unknown message ${show(message.kind ?? 'nothing')}`);
    }
  }

  const decisions = messages.filter((message) => message.kind === 'decided');
  const refused = messages.filter((message) => message.kind === 'refused');
  if (refused.length > 0) refuse(refused[0].code, refused[0].detail);
  // A child that emitted a decision and then died has not finished the run.
  // Reading only the output let a crash after the last answer pass as success,
  // because the exit status was consulted only when stdout was empty.
  if (result.status !== 0) {
    const why = result.signal ? `signal ${result.signal}` : `exit ${result.status}`;
    refuse('worker_failed', `${name}: ${why}${result.stderr ? ` ${result.stderr.slice(0, 400).trim()}` : ''}`.trim());
  }
  return decisions;
}

// Settling is the parent's job whatever language answered, so both entry points
// end here and a foreign worker produces the receipts this engine would produce.
function settle({ name, decisions, events, rendering, budget, tier, at, fabric, traveler, guard, mode }) {
  // The wire is one decision per event, in order, so a surplus is a child that
  // answered twice and a short stream is a child that answered only some. Both
  // are refused before a single one is settled: positional matching would land
  // a surplus on a later event, and a short stream used to settle the answers
  // it did send before the missing one was found, which could forward an event
  // the child never decided.
  if (decisions.length !== events.length) {
    refuse('worker_protocol', `${name}: ${decisions.length} decisions for ${events.length} events`);
  }
  let index = 0;
  return runPipe({
    pack: { id: name, decide: () => refuse('worker_protocol', `${name}: no decision`) },
    events,
    rendering,
    budget,
    tier,
    at,
    fabric,
    traveler,
    guard,
    // A replay through the wire is still a replay, and the record says so.
    mode,
    // The core decides nothing here. It pulls one decision per event from the
    // sandboxed process and settles it exactly as it would settle its own.
    decider: () => {
      const decided = decisions[index];
      index += 1;
      if (!decided) refuse('worker_protocol', `${name}: missing a decision`);
      try {
        return assertDecision(decided.decision);
      } catch (error) {
        refuse('worker_protocol', `${name}: ${error.detail ?? JSON.stringify(decided.decision).slice(0, 200)}`);
      }
    },
  });
}

// A pack whose decider lives in another language. The parent knows the pipe's
// name and nothing about its rules, which is the same deal the JavaScript child
// gets: one event in, one decision out, and every consequential step settled
// here. `spec/worker.md` is the wire.
export function runForeignWorker(options = {}) {
  const {
    id,
    command,
    label = null,
    events,
    rendering,
    budget,
    tier = 'private',
    at = 0,
    fabric = null,
    traveler = null,
    timeoutMs = 5000,
    maxBuffer = 8 * 1024 * 1024,
    guard = null,
    mode = 'live',
    cwd = null,
  } = assertOptions(options, 'runForeignWorker');
  if (typeof id !== 'string' || id.length === 0) refuse('bad_usage', 'a foreign worker needs an id');
  if (!Array.isArray(command)) {
    refuse('bad_usage', 'a foreign worker needs a command as a non-empty list of strings without a NUL');
  }
  // `some` skips a hole in a sparse command, and destructuring the original
  // array then hands `spawnSync` an undefined program. Copy first, then judge
  // the copy that is actually spawned.
  let argvCopy;
  try {
    argvCopy = [...command];
  } catch (error) {
    refuse('bad_usage', `a foreign worker command could not be read: ${errorText(error)}`);
  }
  if (argvCopy.length === 0 || argvCopy.some((part) => typeof part !== 'string' || !part || part.includes('\0'))) {
    refuse('bad_usage', 'a foreign worker needs a command as a non-empty list of strings without a NUL');
  }
  if (label !== null && (typeof label !== 'string' || !label || label.includes('\0'))) {
    refuse('bad_usage', 'a foreign worker label is a non-empty string without a NUL');
  }
  if (cwd !== null && (typeof cwd !== 'string' || !cwd || cwd.includes('\0'))) {
    refuse('bad_usage', 'a foreign worker cwd is a non-empty path without a NUL');
  }
  const list = copyEventList(events, 'a foreign worker');
  assertWorkerOptions({ timeoutMs, maxBuffer, guard, fabric, traveler });
  const permissions = workerPermissions(traveler);
  if (fabric) assertTravelerDecide(traveler, id);

  const normalized = list.map(normalizeEvent);
  const decisions = exchange({
    command: argvCopy,
    init: {
      kind: 'init',
      worker: 1,
      role: LAYER.PACKS,
      permissions,
      // The label is the child's to interpret: a module path, a directory, an
      // environment name. The pipe id is only the name the parent checks.
      pack: label ?? id,
    },
    events: normalized,
    name: id,
    timeoutMs,
    maxBuffer,
    cwd,
  });

  return settle({ name: id, decisions, events: normalized, rendering, budget, tier, at, fabric, traveler, guard, mode });
}

// A pack directory may name a decider that is not a JavaScript module. The file
// sits next to `pack.json` rather than inside it because the manifest is
// packstruct's contract and this is this engine's transport; a port reads the
// manifest and ignores the wire.
// A label is resolved against the pack directory, so it is a path inside that
// directory and nothing else. `../outside` would hand the child a module beside
// the pack, and a link inside that points out is the same escape with a file's
// blessing, so the check is on where the path really is. A label that names no
// file yet is left to the child, because the child is allowed to interpret an
// environment name; the boundary is the directory, not existence.
const confineLabel = (dir, label, path) => {
  const base = resolve(dir);
  const target = resolve(base, label);
  if (target !== base && !target.startsWith(`${base}${sep}`)) {
    refuse('bad_manifest', `${path}: label ${label} is outside ${basename(base)}`);
  }
  // A dangling link is not a missing label. The child is handed the label to
  // open later, so a link that resolves nowhere today can resolve outside the
  // pack tomorrow, after the gate has already passed it. `existsSync` follows
  // the link and says "missing"; `lstat` sees the link and refuses it.
  let info;
  try {
    info = lstatSync(target);
  } catch {
    return target;
  }
  if (info.isSymbolicLink()) {
    try {
      realpathSync(target);
    } catch (error) {
      refuse('bad_manifest', `${path}: label ${label} is a link to nothing: ${errorText(error)}`);
    }
  }
  let realBase;
  let realTarget;
  try {
    realBase = realpathSync(base);
    realTarget = realpathSync(target);
  } catch (error) {
    refuse('bad_manifest', `${path}: label ${label} cannot be resolved inside ${basename(base)}: ${errorText(error)}`);
  }
  if (realTarget !== realBase && !realTarget.startsWith(`${realBase}${sep}`)) {
    refuse('bad_manifest', `${path}: label ${label} resolves outside ${basename(base)}`);
  }
  return target;
};

export function readWorkerSpec(dir) {
  if (typeof dir !== 'string' || dir.length === 0) refuse('bad_manifest', 'a worker spec is read from a pack directory');
  const path = join(dir, 'worker.json');
  const spec = readJsonFile(path, 'bad_manifest', { noFollow: true }).value;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    refuse('bad_manifest', `${path}: worker.json is an object`);
  }
  const { command } = spec;
  if (!Array.isArray(command) || command.length === 0 || command.some((part) => typeof part !== 'string' || !part || part.includes('\0'))) {
    refuse('bad_manifest', `${path}: command must be a non-empty array of strings without a NUL`);
  }
  if (spec.label !== undefined && (typeof spec.label !== 'string' || !spec.label || spec.label.includes('\0'))) {
    refuse('bad_manifest', `${path}: label must be a non-empty string without a NUL`);
  }
  // Without a label the child receives the directory itself; with one, the
  // label is confined to the same directory the pack lives in.
  return Object.freeze({ command: Object.freeze([...command]), label: spec.label ? confineLabel(dir, spec.label, path) : dir });
}
