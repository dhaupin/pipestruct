import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { copyFrozen } from './copy.mjs';
import { assertOptions, pathExists, readJsonFile, refuse, show } from './refusals.mjs';
import { fromJSON } from './trace.mjs';

// A trace is a receipt, and `.this` already has a shape for one: a record is
// `{ id, kind, subject, producer, at, payload, meta }`, the id names the hash of
// the body it points at, and `meta.moved` names the hash of what moved. That is
// the same claim pipestruct's trace makes - "this happened, here is the hash of
// it" - so a trace can be carried into a `.this` tree without a translation
// layer and without trusting a server.
//
// A run is three claims, not one. `receipt` says what happened; `origin` says
// what forged it (the forge, the recipe, the inputs and the outputs); `recipe`
// says how to forge it again (the pack manifest, and the engine version that
// read it). The receipt carries refs to the other two, so a tree can walk from
// "this happened" to "here is how to make it happen again" without asking
// anybody.
//
// The shapes are closed: `.this` refuses a record with an extra key, and so does
// this file. A record that carries a field nobody reads is a field that will
// drift.
export const RECORD_KEYS = Object.freeze(['id', 'kind', 'subject', 'producer', 'at', 'payload', 'meta', 'refs']);
export const PAYLOAD_KEYS = Object.freeze(['sha256', 'mediaType', 'location']);
const RECORD_ID = /^sha256:[a-f0-9]+:(receipt|origin|recipe|fanout)$/;

export const META_KEYS = Object.freeze({
  receipt: ['action', 'moved', 'by'],
  origin: ['forge', 'recipe', 'inputs', 'outputs'],
  recipe: ['forge', 'version'],
  fanout: ['action', 'attempts', 'moved', 'by'],
});

// A run's action is the most severe thing it did, because a receipt that says
// "forward" for a run that dropped an event is a receipt that lies. The order is
// severity, not frequency: a drop outranks a defer, which outranks a degrade.
const SEVERITY = Object.freeze(['drop', 'defer', 'degrade', 'merge', 'forward']);

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const assertKeys = (object, allowed, where) => {
  // A record's payload, meta and refs are read as objects, and `Object.keys`
  // on a null is a TypeError out of a validator that exists to refuse. The
  // shape check comes first, so a null is a schema violation and not a stack.
  if (!object || typeof object !== 'object' || Array.isArray(object)) {
    refuse('schema_violation', `${where} is an object, got ${object === null ? 'null' : typeof object}`);
  }
  let keys;
  try {
    keys = Object.keys(object);
  } catch (error) {
    refuse('schema_violation', `${where} could not be read: ${show(error)}`);
  }
  for (const key of keys) {
    if (!allowed.includes(key)) refuse('schema_violation', `${where} carries ${key}, which is not in the record shape`);
  }
  for (const key of allowed) {
    let present;
    try {
      present = Object.prototype.hasOwnProperty.call(object, key);
    } catch (error) {
      refuse('schema_violation', `${where} could not be read: ${show(error)}`);
    }
    if (key !== 'refs' && !present) {
      refuse('schema_violation', `${where} is missing ${key}`);
    }
  }
};

const readField = (object, key, where) => {
  try {
    return object[key];
  } catch (error) {
    refuse('schema_violation', `${where} could not be read: ${show(error)}`);
  }
};

const assertObjects = (meta, keys, kind) => {
  for (const key of keys) {
    const value = readField(meta, key, `a ${kind} meta`);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      refuse('schema_violation', `a ${kind} meta carries ${key} as an object, got ${show(value)}`);
    }
  }
};

const assertStrings = (meta, keys, kind) => {
  for (const key of keys) {
    const value = readField(meta, key, `a ${kind} meta`);
    if (typeof value !== 'string' || value.length === 0) {
      refuse('schema_violation', `a ${kind} meta names its ${key}`);
    }
  }
};

const assertName = (label, value) => {
  if (typeof value !== 'string' || value.length === 0) {
    refuse('bad_usage', `${label} must be a non-empty string`);
  }
  return value;
};

export function assertRecord(record) {
  if (!record || typeof record !== 'object') refuse('schema_violation', 'a record is an object');
  // A record is extension code's object too. Every field is read once, into a
  // copy, before any check uses it: a stateful getter could otherwise answer
  // `receipt` to the first check and `origin` to the meta lookup, and the
  // validator would judge one record while the caller kept another.
  let own;
  try {
    own = { ...record };
  } catch (error) {
    refuse('schema_violation', `a record could not be read: ${show(error)}`);
  }
  assertKeys(own, RECORD_KEYS, 'the record');
  if (typeof own.kind !== 'string' || own.kind.length === 0) refuse('schema_violation', 'a record names its kind');
  if (!Object.hasOwn(META_KEYS, own.kind)) {
    refuse('schema_violation', `a ${own.kind} record has no shape here; the kinds are ${Object.keys(META_KEYS).join(', ')}`);
  }
  if (typeof own.id !== 'string' || !RECORD_ID.test(own.id) || !own.id.endsWith(`:${own.kind}`)) {
    refuse('schema_violation', `a ${own.kind} id is sha256:<hash>:${own.kind}, got ${show(own.id)}`);
  }
  if (typeof own.subject !== 'string' || own.subject.length === 0) refuse('schema_violation', 'a record names its subject');
  if (typeof own.producer !== 'string' || own.producer.length === 0) refuse('schema_violation', 'a record names its producer');
  if (typeof own.at !== 'string' || Number.isNaN(Date.parse(own.at))) {
    refuse('schema_violation', `a record is dated, got ${show(own.at)}`);
  }
  assertKeys(own.payload, PAYLOAD_KEYS, 'the payload');
  const mediaType = readField(own.payload, 'mediaType', 'the payload');
  const payloadHash = readField(own.payload, 'sha256', 'the payload');
  const payloadLocation = readField(own.payload, 'location', 'the payload');
  if (mediaType !== undefined && typeof mediaType !== 'string') {
    refuse('schema_violation', 'a payload mediaType is a string');
  }
  if (typeof payloadHash !== 'string' || payloadHash.length === 0) {
    refuse('schema_violation', 'a payload names its sha256');
  }
  if (typeof payloadLocation !== 'string' || payloadLocation.length === 0) {
    refuse('schema_violation', 'a payload names its location');
  }
  const metaKeys = META_KEYS[own.kind];
  assertKeys(own.meta, metaKeys, `the ${own.kind} meta`);
  // The action is a closed severity vocabulary, and a receipt is the record
  // that names it. A string outside the set passed this validator while
  // schemas/record.json refused it, so the engine would emit a receipt its own
  // schema called invalid.
  if (own.kind === 'receipt' && !SEVERITY.includes(readField(own.meta, 'action', 'a receipt meta'))) {
    refuse('schema_violation', `a receipt action is one of ${SEVERITY.join(', ')}, got ${show(readField(own.meta, 'action', 'a receipt meta'))}`);
  }
  if (own.kind === 'origin') assertObjects(own.meta, metaKeys, 'origin');
  else if (own.kind === 'fanout') {
    // A fan-out meta carries a number, so the string rule below does not apply.
    // Its action is the same closed severity vocabulary a receipt uses, and its
    // attempt count is a positive whole number, because zero attempts is a claim
    // with no evidence.
    if (!SEVERITY.includes(readField(own.meta, 'action', 'a fanout meta'))) {
      refuse('schema_violation', `a fanout action is one of ${SEVERITY.join(', ')}, got ${show(readField(own.meta, 'action', 'a fanout meta'))}`);
    }
    if (!Number.isInteger(readField(own.meta, 'attempts', 'a fanout meta')) || readField(own.meta, 'attempts', 'a fanout meta') < 1) {
      refuse('schema_violation', `a fanout names a positive whole number of attempts, got ${show(readField(own.meta, 'attempts', 'a fanout meta'))}`);
    }
    assertStrings(own.meta, ['moved', 'by'], 'fanout');
  } else assertStrings(own.meta, metaKeys, own.kind);
  if (own.refs !== undefined) {
    if (!Array.isArray(own.refs)) refuse('schema_violation', 'refs is a list');
    for (const ref of own.refs) {
      // A ref is extension data too. It is read once into a plain object
      // before either check, so a getter cannot answer one shape to the keys
      // and another to the strings.
      let ownRef;
      try {
        ownRef = { ...ref };
      } catch (error) {
        refuse('schema_violation', `a ref could not be read: ${show(error)}`);
      }
      assertKeys(ownRef, ['rel', 'id'], 'a ref');
      assertStrings(ownRef, ['rel', 'id'], 'ref');
    }
  }
  // The validated copy is what the caller gets. Returning the original object
  // let a stateful getter answer the validator and then answer every later
  // reader, so the record was judged as one kind and used as another.
  return copyFrozen(own);
}

// A run's action is the most severe thing it did, because a receipt that says
// "forward" for a run that dropped an event is a receipt that lies. The order is
// severity, not frequency: a drop outranks a defer, which outranks a degrade.
export function actionOf(trace) {
  if (!trace || typeof trace !== 'object') {
    refuse('trace_missing', 'an action is read from a trace with an entries list of objects');
  }
  // The list is read once. A stateful getter could otherwise answer a valid
  // list to the shape check and a different list to the loop, and the receipt
  // would name an action the caller's trace did not carry.
  let entries;
  try {
    entries = trace.entries;
  } catch (error) {
    refuse('trace_missing', `an action could not read the entries list: ${show(error)}`);
  }
  let length;
  try {
    length = entries.length;
  } catch (error) {
    refuse('trace_missing', `an action could not read the entries list: ${show(error)}`);
  }
  if (!Array.isArray(entries) || !Number.isInteger(length) || length < 0) {
    refuse('trace_missing', 'an action is read from a trace with an entries list of objects');
  }
  // `some` and `for...of` skip a hole, so a sparse list passed the shape check
  // and then handed the loop an undefined entry. Read every index explicitly.
  for (let index = 0; index < length; index += 1) {
    const entry = entries[index];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      refuse('trace_missing', 'an action is read from a trace with an entries list of objects');
    }
  }
  const actions = new Set();
  // One pass: a plan names a decision, and a settle names what happened. A
  // forward that settled as a deferral never made the call, so a run whose
  // only forwards deferred is a deferral however the plans read.
  for (let index = 0; index < length; index += 1) {
    const entry = entries[index];
    if (entry.phase === 'plan') {
      if (!SEVERITY.includes(entry.action)) {
        refuse('trace_missing', `a plan action is one of ${SEVERITY.join(', ')}, got ${show(entry.action)}`);
      }
      actions.add(entry.action);
    } else if (entry.phase === 'settle') {
      if (entry.outcome?.deferred === true) actions.add('defer');
    } else {
      refuse('trace_missing', `an entry phase is plan or settle, got ${show(entry.phase)}`);
    }
  }
  return SEVERITY.find((action) => actions.has(action)) ?? 'forward';
}

const readTrace = (path) => {
  if (typeof path !== 'string' || path.length === 0) refuse('bad_usage', 'receiptFor needs a trace path');
  if (!existsSync(path)) refuse('trace_missing', `${path} is not a file`);
  const { bytes, value } = readJsonFile(path, 'trace_missing');
  return { bytes, hash: sha256(bytes), trace: fromJSON(value) };
};

/**
 * Turn a trace file into a `.this` receipt record: the body is the trace, so the
 * hash in the id is the hash of the trace and `meta.moved` is the same hash.
 *
 * @param {string} path a trace file written by `pipestruct run`
 * @param {{by?: string, producer?: string, at?: string, location?: string, refs?: Array<{rel: string, id: string}>}} [options]
 */
export function receiptFor(path, options = {}) {
  const { by = 'pipestruct', producer = 'pipestruct', at = new Date().toISOString(), location = null, refs = [] } = assertOptions(options, 'receiptFor');
  if (!Array.isArray(refs)) refuse('schema_violation', 'a receipt refs is a list');
  const { hash, trace } = readTrace(path);
  const record = {
    id: `sha256:${hash}:receipt`,
    kind: 'receipt',
    subject: trace.pipe,
    producer: assertName('a receipt producer', producer),
    at,
    payload: { sha256: hash, mediaType: 'application/json', location: location ?? path },
    meta: { action: actionOf(trace), moved: hash, by: assertName('a receipt by', by) },
  };
  if (refs.length > 0) record.refs = refs;
  return assertRecord(record);
}

/**
 * The pack manifest as a `.this` recipe: a template a forge understands. The
 * body is `pack.json`, so the recipe changes when the pack does.
 *
 * @param {string} packDir a pack directory with a `pack.json`
 * @param {{version: string, forge?: string, producer?: string, at?: string, location?: string}} options
 */
export function recipeFor(packDir, options = {}) {
  const { version, forge = 'pipestruct', producer = 'pipestruct', at = new Date().toISOString(), location = null } = assertOptions(options, 'recipeFor');
  if (typeof packDir !== 'string' || packDir.length === 0) {
    refuse('bad_usage', 'a recipe is read from a pack directory');
  }
  if (typeof version !== 'string' || version.length === 0) {
    refuse('schema_violation', 'a recipe names the forge version, because a recipe read by another engine is not the same recipe');
  }
  const recipeProducer = assertName('a recipe producer', producer);
  const recipeForge = assertName('a recipe forge', forge);
  const manifestPath = join(packDir, 'pack.json');
  if (!pathExists(manifestPath)) refuse('bad_manifest', `${packDir} has no pack.json`);
  const { bytes, value: manifest } = readJsonFile(manifestPath, 'bad_manifest', { noFollow: true });
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    refuse('bad_manifest', `${manifestPath} is not a manifest object`);
  }
  if (typeof manifest.name !== 'string' || manifest.name.length === 0) {
    refuse('bad_manifest', `${manifestPath} has no name`);
  }
  return assertRecord({
    id: `sha256:${sha256(bytes)}:recipe`,
    kind: 'recipe',
    subject: manifest.name,
    producer: recipeProducer,
    at,
    payload: { sha256: sha256(bytes), mediaType: 'application/json', location: location ?? manifestPath },
    meta: { forge: recipeForge, version },
  });
}

/**
 * What forged a run: the forge, the recipe it read, the inputs it was given and
 * the outputs it produced. The body is the trace, the same one the receipt
 * points at, because the origin is a claim about that run.
 *
 * @param {{tracePath: string, packDir: string, eventsPath?: string|null, version: string, by?: string, producer?: string, at?: string, location?: string}} options
 */
export function originFor(options = {}) {
  const { tracePath, packDir, eventsPath = null, version, by = 'pipestruct', producer = 'pipestruct', at = new Date().toISOString(), location = null } = assertOptions(options, 'originFor');
  const originProducer = assertName('an origin producer', producer);
  const originBy = assertName('an origin by', by);
  const { hash, trace } = readTrace(tracePath);
  const recipe = recipeFor(packDir, { version, producer: originProducer, at, location: null });
  // The trace is the output, not an input: an origin that listed it twice would
  // make a run look like it consumed itself.
  const inputs = {};
  if (eventsPath) {
    const { bytes } = readJsonFile(eventsPath, 'bad_event');
    inputs.events = { sha256: sha256(bytes), location: eventsPath };
  }
  const plans = trace.entries.filter((entry) => entry.phase === 'plan').length;
  return assertRecord({
    id: `sha256:${hash}:origin`,
    kind: 'origin',
    subject: trace.pipe,
    producer: originProducer,
    at,
    payload: { sha256: hash, mediaType: 'application/json', location: location ?? tracePath },
    meta: {
      forge: { name: originProducer, version: String(version) },
      recipe: { id: recipe.id, kind: 'recipe', version: String(version) },
      inputs,
      outputs: { trace: { sha256: hash, location: location ?? tracePath }, planned: plans, by: originBy },
    },
  });
}

/**
 * The three records a run makes, with the receipt pointing at the other two.
 * Pass `packDir` only when the caller knows which pack ran; without it a run is
 * still a receipt, just not a forging anybody can repeat.
 */
export function recordsFor(options = {}) {
  const { tracePath, packDir = null, eventsPath = null, version, by = 'pipestruct', producer = 'pipestruct', at = new Date().toISOString(), location = null } = assertOptions(options, 'recordsFor');
  if (!packDir) return { receipt: receiptFor(tracePath, { by, producer, at, location }) };
  const recipe = recipeFor(packDir, { version, producer, at });
  const origin = originFor({ tracePath, packDir, eventsPath, version, by, producer, at, location });
  const receipt = receiptFor(tracePath, {
    by,
    producer,
    at,
    location,
    refs: [{ rel: 'origin', id: origin.id }, { rel: 'recipe', id: recipe.id }],
  });
  return { receipt, origin, recipe };
}

// An action id names the logical action, never the attempt: two attempts at the
// same action share it, and the fan-out is what makes that claim auditable.
const ACTION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;

/**
 * One named action over its attempts. An agent's logical action can become
 * dozens of tool calls, each with its own trace; a fan-out is the record that
 * says they were one action, not dozens of unrelated runs. The body names every
 * attempt by the hash of its trace, and the record's action is the most severe
 * any attempt reached.
 *
 * @param {{action: string, traces: string[], by?: string, producer?: string, at?: string, location: string}} options
 */
export function fanoutFor(options = {}) {
  const { action, traces, by = 'pipestruct', producer = 'pipestruct', at = new Date().toISOString(), location = null } = assertOptions(options, 'fanoutFor');
  if (typeof action !== 'string' || !ACTION_ID.test(action)) {
    refuse('bad_usage', 'a fan-out names its action with a non-empty id of letters, digits, dot, underscore, colon or dash');
  }
  if (!Array.isArray(traces)) {
    refuse('bad_usage', 'a fan-out needs at least one trace, because an action with no attempt is a claim with no evidence');
  }
  let tracePaths;
  try {
    tracePaths = Array.from(traces);
  } catch (error) {
    refuse('bad_usage', `a fan-out could not read its traces: ${show(error)}`);
  }
  if (tracePaths.length === 0) {
    refuse('bad_usage', 'a fan-out needs at least one trace, because an action with no attempt is a claim with no evidence');
  }
  if (typeof location !== 'string' || location.length === 0) {
    refuse('bad_usage', 'a fan-out needs a location for its body');
  }
  const fanoutBy = assertName('a fan-out by', by);
  const fanoutProducer = assertName('a fan-out producer', producer);
  const attempts = tracePaths.map((path) => {
    const { hash, trace } = readTrace(path);
    const plans = trace.entries.filter((entry) => entry.phase === 'plan');
    const settles = trace.entries.filter((entry) => entry.phase === 'settle');
    const count = (name) => plans.filter((plan) => plan.action === name).length;
    // A plan that deferred is not a forward, however it was planned. Counting
    // plans alone reported one call as both forwarded and deferred.
    const deferredEvents = new Set(settles.filter((settle) => settle.outcome?.deferred === true).map((settle) => settle.event));
    const plannedDefer = new Set(plans.filter((plan) => plan.action === 'defer').map((plan) => plan.event));
    const last = plans[plans.length - 1]?.attribution;
    return {
      trace: { sha256: hash, location: path },
      pipe: String(trace.pipe ?? 'unknown'),
      tier: trace.tier ?? null,
      mode: trace.mode ?? null,
      action: actionOf(trace),
      events: plans.length,
      forwards: plans.filter((plan) => (plan.action === 'forward' || plan.action === 'degrade') && !deferredEvents.has(plan.event)).length,
      deferred: plannedDefer.size + [...deferredEvents].filter((event) => !plannedDefer.has(event)).length,
      dropped: count('drop'),
      merged: count('merge'),
      budget: Number.isInteger(trace.budget) ? trace.budget : null,
      remaining: Number.isInteger(last?.remaining) ? last.remaining : null,
    };
  });
  const actions = new Set(attempts.map((attempt) => attempt.action));
  const mostSevere = SEVERITY.find((name) => actions.has(name)) ?? 'forward';
  const body = copyFrozen({ schema: 'fanout: 1', action, attempts });
  const bytes = Buffer.from(`${JSON.stringify(body, null, 2)}\n`, 'utf8');
  const hash = sha256(bytes);
  const record = assertRecord({
    id: `sha256:${hash}:fanout`,
    kind: 'fanout',
    subject: action,
    producer: fanoutProducer,
    at,
    payload: { sha256: hash, mediaType: 'application/json', location },
    meta: { action: mostSevere, attempts: attempts.length, moved: hash, by: fanoutBy },
  });
  return { record, body, bytes };
}
