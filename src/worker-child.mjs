// The sandboxed half. This process imports one pack and answers decisions.
// It gets events and nothing else: no state, no budget, no trace, no rendering,
// no credential, no fabric. Everything that makes a decision consequential
// stays in the parent, so a pack that goes wrong here can only go wrong about
// what it decided, never about what was recorded or what was sent.
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { errorText, show } from './refusals.mjs';

const LAYER = 'packs';
const NEEDED = ['decide'];

const emit = (message) => {
  let line;
  try {
    line = JSON.stringify(message);
  } catch {
    // A pack can answer with a value JSON cannot carry. The child's job is to
    // report that on the wire, not to die with a stack and an empty stdout.
    line = '{"kind":"refused","code":"worker_protocol","detail":"a worker message could not be serialized"}';
    writeSync(1, `${line}\n`);
    process.exit(2);
  }
  // stdout is a pipe and `write` is queued, so a later `process.exit` can drop
  // a decision that was already accepted. A synchronous write puts the line on
  // the wire before the child leaves, which is what makes a refusal the child
  // exits on still reach the parent.
  writeSync(1, `${line}\n`);
};

const die = (code, detail) => {
  emit({ kind: 'refused', code, detail });
  process.exit(2);
};

// A pack may throw any value, including a Proxy whose `code` or `detail` getter
// throws. Reading those fields in the catch block turned a reported child fault
// into an unhandled child stack, so the refusal fields are read behind a guard
// and a value that is not a string code is not a refusal the frame knows.
const refusalOf = (error) => {
  let code;
  let detail;
  try {
    code = error?.code;
  } catch {
    return null;
  }
  try {
    detail = error?.detail;
  } catch {
    detail = null;
  }
  return typeof code === 'string' && code.length > 0 ? { code, detail } : null;
};

const readStdin = async () => {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
};

const main = async () => {
  const [fromArgv] = process.argv.slice(2);

  const raw = await readStdin();
  const lines = raw.split('\n').filter((line) => line.trim().length > 0);

  let init;
  try {
    init = JSON.parse(lines.shift());
  } catch {
    die('worker_protocol', 'the first message was not JSON');
  }
  if (init?.kind !== 'init') die('worker_protocol', 'the first message was not init');
  if (init.worker !== 1) die('worker_protocol', `worker ${init.worker} is not 1`);
  // The label travels in the init message, so a child is spawned with no
  // positional contract of its own. argv stays as the fallback this file had.
  const packPath = init.pack ?? fromArgv;
  if (!packPath) die('worker_role', 'no pack path was given');

  // Rules and role are declared by the parent, checked here. A worker that was
  // not initialized for this role does not run, which is what makes the init
  // message a gate rather than a formality.
  if (init.role !== LAYER) die('worker_role', `role ${init.role} is not ${LAYER}`);
  for (const permission of NEEDED) {
    if (!Array.isArray(init.permissions) || !init.permissions.includes(permission)) {
      die('worker_role', `the init grants no ${permission}`);
    }
  }

  let module;
  try {
    module = await import(pathToFileURL(packPath).href);
  } catch (error) {
    die('bad_manifest', `${packPath}: ${errorText(error)}`);
  }

  // The entry is extension code, so its fields are read once. A stateful getter
  // could otherwise pass the shape check with a function and hand the call a
  // different value, or announce one id and fail under another.
  let packId;
  let packDecide;
  let packApplies;
  try {
    packId = module.default?.id;
    packDecide = module.default?.decide;
    packApplies = module.default?.appliesTo;
  } catch (error) {
    die('bad_manifest', `${packPath}: entry could not be read: ${errorText(error)}`);
  }
  if (typeof packDecide !== 'function') die('bad_manifest', `${packPath} has no decide()`);
  if (packApplies !== undefined && typeof packApplies !== 'function') {
    die('bad_manifest', `${packPath} appliesTo is not a function`);
  }

  // A pack id is a name, and the manifest name it must match is a string.
  // `show` used to turn a non-string id into a string the parent could compare,
  // so an id of `7` passed a pack named `"7"` while the in-process loader
  // refused the same entry. Refuse here, before `ready`, so a non-string id
  // cannot wear the manifest's name.
  if (typeof packId !== 'string' || packId.length === 0) {
    die('worker_mismatch', `${packPath}: entry id is ${show(packId ?? 'nothing')}, not a name`);
  }
  const announced = packId;
  const name = announced;
  emit({ kind: 'ready', worker: 1, id: announced });

  for (const line of lines) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      die('worker_protocol', 'an event was not JSON');
    }
    if (message?.kind !== 'event') die('worker_protocol', `unknown message ${message?.kind}`);

    const event = message.event;
    let applicable = true;
    try {
      applicable = packApplies ? packApplies(event) : true;
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) {
        emit({ kind: 'refused', code: refusal.code, detail: refusal.detail ?? errorText(error) });
        continue;
      }
      emit({ kind: 'refused', code: 'worker_failed', detail: `${name}.appliesTo: ${errorText(error)}` });
      continue;
    }
    if (!applicable) {
      emit({ kind: 'decided', decision: { verdict: 'HELD', action: 'forward', reason: 'not applicable' } });
      continue;
    }

    let decided;
    try {
      decided = packDecide({ event });
    } catch (error) {
      // A refusal is a decision the frame understands. Anything else is a
      // fault, and a fault is reported rather than guessed at.
      const refusal = refusalOf(error);
      if (refusal) {
        emit({ kind: 'refused', code: refusal.code, detail: refusal.detail ?? errorText(error) });
        continue;
      }
      emit({ kind: 'refused', code: 'worker_failed', detail: `${name}.decide: ${errorText(error)}` });
      continue;
    }

    emit({ kind: 'decided', decision: decided });
  }

  emit({ kind: 'done' });
};

await main();
