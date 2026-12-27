import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runPipe } from '../src/harness.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createBudget } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { packFromTable } from '../src/table.mjs';
import { runForeignWorker, readWorkerSpec } from '../src/worker.mjs';

// `spec/worker.md` claims a pack's decider may live in another language without
// the receipts noticing. The only way to know is to run one: the Python child
// decides, this engine settles, and the receipts are compared field for field.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const child = join(root, 'ports', 'python', 'pipestruct', 'worker.py');

const spec = {
  id: 'wire-demo',
  fallback: { verdict: 'HELD', action: 'forward', reason: 'no rule for this event' },
  rules: [
    { when: { class: 'coalescible' }, then: { verdict: 'HELD', action: 'merge', reason: 'writes merge' } },
    { when: { class: 'serial' }, then: { verdict: 'BOUNDED', action: 'forward', reason: 'serial is paced' } },
  ],
};

const events = [
  { id: 'e1', key: 'a', class: 'coalescible', seq: 0, payload: { v: 1 } },
  { id: 'e2', key: 'a', class: 'coalescible', seq: 1, payload: { v: 2 } },
  { id: 'e3', key: 'b', class: 'serial', seq: 2, payload: { v: 3 } },
];

const rendering = () => resolveRendering(createRenderings(), 'virtual', {});
// A worker pack still declares an entry, even though this engine never imports
// it. The declaration is what names the source the child runs.
const foreignManifest = (dir, body = {}) => {
  writeFileSync(join(dir, 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'wire-demo',
    description: 'A pack decided by the Python child behind the worker wire.',
    version: '0.1.0',
    entry: 'worker.py',
    ...body,
  }));
  writeFileSync(join(dir, 'worker.py'), 'print("the host runs this file, not the engine")\n');
};
const scratch = (body) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-wire-'));
  const path = join(dir, 'pack.json');
  writeFileSync(path, JSON.stringify(body));
  return path;
};

// A child written to break one rule at a time, so the boundary is tested rather
// than assumed. `node -e` keeps it to one line and out of the fixture tree.
const fake = (ready, decision) => ['node', '-e', `
const lines = require('node:fs').readFileSync(0, 'utf8').split('\\n').filter((line) => line.trim());
process.stdout.write(JSON.stringify(${JSON.stringify(ready)}) + '\\n');
for (const _ of lines.slice(1)) process.stdout.write(JSON.stringify({ kind: 'decided', decision: ${JSON.stringify(decision)} }) + '\\n');
`];

test('a Python decider produces the receipts this engine would produce', () => {
  const here = runPipe({
    pack: packFromTable(spec),
    events,
    rendering: rendering(),
    budget: createBudget(2),
  }).receipts;

  const there = runForeignWorker({
    id: 'wire-demo',
    command: ['python3', child],
    label: scratch(spec),
    events,
    rendering: rendering(),
    budget: createBudget(2),
  }).receipts;

  assert.deepEqual(there, here);
});

test('the shipped Python worker pack produces the receipts its table declares', () => {
  const packDir = join(root, 'packs', 'public', 'pipe-python-rules');
  const rules = JSON.parse(readFileSync(join(packDir, 'rules.json'), 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-shipped-foreign-'));
  const eventsPath = join(dir, 'events.json');
  writeFileSync(eventsPath, JSON.stringify(events));
  const result = spawnSync(process.execPath, [join(root, 'bin', 'cli.mjs'), 'run', '--pack', packDir, '--events', eventsPath, '--budget', '2'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  const here = runPipe({
    pack: packFromTable(rules),
    events,
    rendering: rendering(),
    budget: createBudget(2),
  }).receipts;
  assert.deepEqual(JSON.parse(result.stdout).receipts, here);
});

test('a child decision JSON cannot carry is a worker_protocol refusal, not a dead child', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-worker-big-'));
  const entry = join(dir, 'index.mjs');
  writeFileSync(entry, `export default { id: 'big-decision', decide: () => ({ verdict: 'HELD', action: 'forward', reason: 'x', extra: { n: 1n } }) };\n`);
  const init = { kind: 'init', worker: 1, role: 'packs', permissions: ['observe', 'decide'], pack: entry };
  const event = { kind: 'event', event: { id: 'e1', class: 'serial', seq: 0, payload: {} } };
  const run = spawnSync(process.execPath, [join(root, 'src', 'worker-child.mjs'), entry], {
    input: `${JSON.stringify(init)}\n${JSON.stringify(event)}\n`,
    encoding: 'utf8',
  });
  assert.equal(run.status, 2, run.stderr);
  const messages = run.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(messages[0].kind, 'ready');
  assert.deepEqual(messages[1], {
    kind: 'refused',
    code: 'worker_protocol',
    detail: 'a worker message could not be serialized',
  });
});

test('a decision outside the vocabulary is refused at the boundary, not settled', () => {
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: fake({ kind: 'ready', worker: 1, id: 'wire-demo' }, { verdict: 'MAYBE', action: 'forward' }),
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error.code === 'worker_protocol',
  );
});

test('a child that answers and then exits non-zero has not finished the run', () => {
  const command = ['node', '-e', `
const lines = require('node:fs').readFileSync(0, 'utf8').split('\\n').filter((line) => line.trim());
process.stdout.write(JSON.stringify({ kind: 'ready', worker: 1, id: 'wire-demo' }) + '\\n');
process.stdout.write(JSON.stringify({ kind: 'decided', decision: { verdict: 'HELD', action: 'forward', reason: 'r' } }) + '\\n');
process.exit(1);
`];
  assert.throws(
    () => runForeignWorker({ id: 'wire-demo', command, events: [events[0]], rendering: rendering(), budget: createBudget(2) }),
    (error) => error.code === 'worker_failed',
  );
});

test('a decision that arrives before ready is not a decision from the named pack', () => {
  const command = ['node', '-e', `
const lines = require('node:fs').readFileSync(0, 'utf8').split('\\n').filter((line) => line.trim());
process.stdout.write(JSON.stringify({ kind: 'decided', decision: { verdict: 'HELD', action: 'forward', reason: 'r' } }) + '\\n');
process.stdout.write(JSON.stringify({ kind: 'ready', worker: 1, id: 'wire-demo' }) + '\\n');
`];
  assert.throws(
    () => runForeignWorker({ id: 'wire-demo', command, events: [events[0]], rendering: rendering(), budget: createBudget(2) }),
    (error) => error.code === 'worker_protocol',
  );
});

test('ready without an id is not agreement with the manifest name', () => {
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: fake({ kind: 'ready', worker: 1 }, { verdict: 'HELD', action: 'forward', reason: 'r' }),
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error.code === 'worker_mismatch',
  );
});

test('a child that speaks another wire is refused rather than guessed at', () => {
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: fake({ kind: 'ready', worker: 2, id: 'wire-demo' }, { verdict: 'HELD', action: 'forward' }),
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error.code === 'worker_protocol',
  );
});

test('a child that answers to another name is not the pack the registry allowed', () => {
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: fake({ kind: 'ready', worker: 1, id: 'some-other-pipe' }, { verdict: 'HELD', action: 'forward' }),
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error.code === 'worker_mismatch',
  );
});

test('the Python child refuses a role it was not initialized for', () => {
  const packPath = scratch(spec);
  const result = spawnSync('python3', [child], {
    input: `${JSON.stringify({ kind: 'init', worker: 1, role: 'srv', permissions: ['decide'], pack: packPath })}\n`,
    encoding: 'utf8',
  });
  assert.match(result.stdout, /worker_role/);
  assert.notEqual(result.status, 0);
});

test('the Python child refuses an event message with no event object', () => {
  const packPath = scratch(spec);
  const result = spawnSync('python3', [child], {
    input: `${JSON.stringify({ kind: 'init', worker: 1, role: 'packs', permissions: ['decide'], pack: packPath })}\n{"kind":"event"}\n`,
    encoding: 'utf8',
  });
  assert.match(result.stdout, /worker_protocol/);
  assert.equal(result.status, 2);
});

test('the Python child refuses a permissions value that is not a list of names', () => {
  const packPath = scratch(spec);
  const result = spawnSync('python3', [child], {
    input: `${JSON.stringify({ kind: 'init', worker: 1, role: 'packs', permissions: 'decide', pack: packPath })}\n`,
    encoding: 'utf8',
  });
  assert.match(result.stdout, /worker_role/);
  assert.notEqual(result.status, 0);
});

test('the JS child reads a pack entry once, so a getter cannot pass the check and change the call', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-worker-once-'));
  const entry = join(dir, 'index.mjs');
  writeFileSync(entry, `let reads = 0; export default { id: 'once', get decide() { reads += 1; return reads === 1 ? () => ({ verdict: 'HELD', action: 'forward', reason: 'r' }) : null; } };\n`);
  const init = { kind: 'init', worker: 1, role: 'packs', permissions: ['observe', 'decide'], pack: entry };
  const event = { kind: 'event', event: { id: 'e1', class: 'serial', seq: 0, payload: {} } };
  const result = spawnSync(process.execPath, [join(root, 'src', 'worker-child.mjs')], {
    input: `${JSON.stringify(init)}\n${JSON.stringify(event)}\n`,
    encoding: 'utf8',
  });
  const messages = result.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(messages[0].kind, 'ready');
  assert.equal(messages[1].kind, 'decided');
});

test('the Python child refuses a pack that is not a table', () => {
  const packPath = scratch({ id: 'no-rules' });
  const result = spawnSync('python3', [child], {
    input: `${JSON.stringify({ kind: 'init', worker: 1, role: 'packs', permissions: ['decide'], pack: packPath })}\n`,
    encoding: 'utf8',
  });
  assert.match(result.stdout, /bad_manifest/);
});

test('a pack directory that names a foreign decider runs through the CLI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-foreign-'));
  foreignManifest(dir, { title: 'wire demo' });
  writeFileSync(join(dir, 'rules.json'), JSON.stringify(spec));
  writeFileSync(join(dir, 'worker.json'), JSON.stringify({ command: ['python3', child], label: 'rules.json' }));
  const eventsPath = join(dir, 'events.json');
  writeFileSync(eventsPath, JSON.stringify(events));

  const result = spawnSync(process.execPath, [join(root, 'bin', 'cli.mjs'), 'run', '--pack', dir, '--events', eventsPath, '--budget', '2'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  const here = runPipe({
    pack: packFromTable(spec),
    events,
    rendering: rendering(),
    budget: createBudget(2),
  }).receipts;
  assert.deepEqual(JSON.parse(result.stdout).receipts, here);
});

test('a foreign pack whose pack.json is not an object refuses instead of a TypeError', () => {
  for (const manifest of ['null', '{}']) {
    const dir = mkdtempSync(join(tmpdir(), 'pipestruct-foreign-'));
    writeFileSync(join(dir, 'pack.json'), manifest);
    writeFileSync(join(dir, 'worker.json'), JSON.stringify({ command: ['pipestruct-no-such-binary-xyz'] }));
    const eventsPath = join(dir, 'events.json');
    writeFileSync(eventsPath, JSON.stringify([events[0]]));

    const result = spawnSync(process.execPath, [join(root, 'bin', 'cli.mjs'), 'run', '--pack', dir, '--events', eventsPath], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 2, `${manifest}: ${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /bad_manifest/, `${manifest}: the refusal names the manifest`);
    assert.doesNotMatch(result.stderr, /engine error|TypeError/, `${manifest}: no stack out of the run`);
  }
});

test('a foreign pack whose pack.json is not an object refuses on replay too, not a TypeError', () => {
  for (const manifest of ['null', '{}']) {
    const dir = mkdtempSync(join(tmpdir(), 'pipestruct-foreign-'));
    writeFileSync(join(dir, 'pack.json'), manifest);
    writeFileSync(join(dir, 'worker.json'), JSON.stringify({ command: ['pipestruct-no-such-binary-xyz'] }));
    const tracePath = join(dir, 'trace.json');
    const live = runPipe({ pack: packFromTable(spec), events, rendering: rendering(), budget: createBudget(2) });
    writeFileSync(tracePath, JSON.stringify(live.trace));

    const result = spawnSync(process.execPath, [join(root, 'bin', 'cli.mjs'), 'replay', '--trace', tracePath, '--pack', dir], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 2, `${manifest}: ${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /bad_manifest/, `${manifest}: the refusal names the manifest`);
    assert.doesNotMatch(result.stderr, /engine error|TypeError/, `${manifest}: no stack out of the replay`);
  }
});

test('a foreign pack still needs an entry that exists inside the pack', () => {
  for (const manifest of [
    { name: 'wire-demo' },
    { name: 'wire-demo', entry: 'ghost.py' },
    { name: 'wire-demo', entry: '../outside.py' },
    { name: 'wire-demo', entry: 'subdir' },
  ]) {
    const dir = mkdtempSync(join(tmpdir(), 'pipestruct-foreign-entry-'));
    if (manifest.entry === 'subdir') mkdirSync(join(dir, 'subdir'));
    writeFileSync(join(dir, 'pack.json'), JSON.stringify(manifest));
    writeFileSync(join(dir, 'worker.json'), JSON.stringify({ command: ['pipestruct-no-such-binary-xyz'] }));
    const eventsPath = join(dir, 'events.json');
    writeFileSync(eventsPath, JSON.stringify([events[0]]));
    const result = spawnSync(process.execPath, [join(root, 'bin', 'cli.mjs'), 'run', '--pack', dir, '--events', eventsPath], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 2, `${JSON.stringify(manifest)}: ${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /bad_manifest/, `${JSON.stringify(manifest)}: the refusal names the manifest`);
    assert.doesNotMatch(result.stderr, /worker_failed/, `${JSON.stringify(manifest)}: the child never ran`);
  }
});

test('a worker.json that names a missing executable refuses rather than skipping the pack', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-foreign-'));
  foreignManifest(dir);
  writeFileSync(join(dir, 'worker.json'), JSON.stringify({ command: ['pipestruct-no-such-binary-xyz'] }));
  const eventsPath = join(dir, 'events.json');
  writeFileSync(eventsPath, JSON.stringify([events[0]]));

  const result = spawnSync(process.execPath, [join(root, 'bin', 'cli.mjs'), 'run', '--pack', dir, '--events', eventsPath], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /worker_failed/);
});

test('a worker.json that is not a command refuses as bad_manifest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-foreign-'));
  foreignManifest(dir);
  writeFileSync(join(dir, 'worker.json'), JSON.stringify({ command: 'python3 worker.py' }));
  const eventsPath = join(dir, 'events.json');
  writeFileSync(eventsPath, JSON.stringify([events[0]]));

  const result = spawnSync(process.execPath, [join(root, 'bin', 'cli.mjs'), 'run', '--pack', dir, '--events', eventsPath], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /bad_manifest/);
});

test('a worker.json label is a path inside the pack, and the spec is an object', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-worker-spec-'));
  const write = (value) => writeFileSync(join(dir, 'worker.json'), typeof value === 'string' ? value : JSON.stringify(value));
  const bad = (error) => error instanceof PipeRefusal && error.code === 'bad_manifest';

  write({ command: ['python3', 'worker.py'], label: '../outside.json' });
  assert.throws(() => readWorkerSpec(dir), bad);
  write({ command: ['python3', 'worker.py'], label: '..' });
  assert.throws(() => readWorkerSpec(dir), bad);
  write({ command: ['python3', 'worker.py'], label: 'a\0b' });
  assert.throws(() => readWorkerSpec(dir), bad);
  write('null');
  assert.throws(() => readWorkerSpec(dir), bad);
  write('[]');
  assert.throws(() => readWorkerSpec(dir), bad);
  write({ command: ['python3', 'worker.py'], label: 'rules.json' });
  const workerSpec = readWorkerSpec(dir);
  assert.equal(workerSpec.label, join(dir, 'rules.json'));
  assert.throws(() => { workerSpec.command.push('--forged'); }, TypeError);
});

test('a worker command and label are argv, not an injection point', () => {
  const badUsage = (error) => error instanceof PipeRefusal && error.code === 'bad_usage';
  const badManifest = (error) => error instanceof PipeRefusal && error.code === 'bad_manifest';
  const base = { id: 'argv-demo', events: [], rendering: rendering(), budget: createBudget(1) };

  assert.throws(() => runForeignWorker({ ...base, command: ['node', '\0'] }), badUsage);
  assert.throws(() => runForeignWorker({ ...base, command: ['node'], label: '' }), badUsage);
  assert.throws(() => runForeignWorker({ ...base, command: ['node'], label: 'a\0b' }), badUsage);

  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-worker-argv-'));
  writeFileSync(join(dir, 'worker.json'), JSON.stringify({ command: ['python3', 'worker.py', '\0'] }));
  assert.throws(() => readWorkerSpec(dir), badManifest);
});

test('a foreign pack replays a trace with the same decisions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-foreign-'));
  foreignManifest(dir);
  writeFileSync(join(dir, 'rules.json'), JSON.stringify(spec));
  writeFileSync(join(dir, 'worker.json'), JSON.stringify({ command: ['python3', child], label: 'rules.json' }));

  // The trace comes from an in-process run of the same pack, so a replay that
  // agrees is a replay of the wire rather than of the file it just wrote.
  const live = runPipe({
    pack: packFromTable(spec),
    events,
    rendering: rendering(),
    budget: createBudget(2),
  });
  const tracePath = join(dir, 'trace.json');
  writeFileSync(tracePath, JSON.stringify(live.trace));

  const result = spawnSync(process.execPath, [join(root, 'bin', 'cli.mjs'), 'replay', '--trace', tracePath, '--pack', dir], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const report = JSON.parse(result.stdout);
  assert.equal(report.deterministic, true);
  assert.equal(report.decisions, events.length);
});

// The wire is newline-delimited JSON *objects*. A child that prints `null`, a
// number or an array printed a line the parent could parse but could not read,
// and `messages.find((message) => message.kind === 'ready')` read `.kind` off
// `null` and threw a TypeError out of the parent instead of refusing the wire.
test('a line that parses but is not a message is refused, not crashed on', () => {
  for (const line of [null, 7, 'text', [1, 2]]) {
    assert.throws(
      () => runForeignWorker({
        id: 'wire-demo',
        command: fake(line, { verdict: 'HELD', action: 'forward' }),
        events: [events[0]],
        rendering: rendering(),
        budget: createBudget(2),
      }),
      (error) => error.code === 'worker_protocol' && /not a message/.test(error.detail),
      String(line),
    );
  }
});

// The wire is one decision per event, in order, and the parent matched them by
// position. A child that answered twice for one event had its surplus ignored,
// which sounds harmless and is not: the surplus shifts every later answer onto
// the wrong event, so the plan is built from decisions that belong to other
// writes. The surplus is refused before a single decision is settled.
const greedy = (ready) => ['node', '-e', `
const lines = require('node:fs').readFileSync(0, 'utf8').split('\\n').filter((line) => line.trim());
process.stdout.write(JSON.stringify(${JSON.stringify(ready)}) + '\\n');
for (const _ of lines.slice(1)) {
  for (const n of [1, 2]) process.stdout.write(JSON.stringify({ kind: 'decided', decision: { verdict: 'HELD', action: 'forward' } }) + '\\n');
}
`];

test('a child that answers twice for one event is refused, not lined up by position', () => {
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: greedy({ kind: 'ready', worker: 1, id: 'wire-demo' }),
      events: [events[0], events[1]],
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error.code === 'worker_protocol' && /4 decisions for 2 events/.test(error.detail),
  );
});

// Fewer answers than events used to settle the answers that did arrive, so the
// first event could be forwarded before the missing one was found. The short
// stream is now refused before the first receipt or the first dial.
const short = (ready) => ['node', '-e', `
const lines = require('node:fs').readFileSync(0, 'utf8').split('\\n').filter((line) => line.trim());
process.stdout.write(JSON.stringify(${JSON.stringify(ready)}) + '\\n');
process.stdout.write(JSON.stringify({ kind: 'decided', decision: { verdict: 'HELD', action: 'forward', reason: 'only one' } }) + '\\n');
`];

test('a child that answers once for two events is refused before anything settles', () => {
  let sends = 0;
  const spy = {
    name: 'spy',
    dials: true,
    send: () => {
      sends += 1;
      return { ok: true, status: 200, headers: {}, body: 'ok' };
    },
  };
  const two = [
    { id: 'e1', key: 'a', class: 'serial', seq: 0, payload: {} },
    { id: 'e2', key: 'b', class: 'serial', seq: 1, payload: {} },
  ];
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: short({ kind: 'ready', worker: 1, id: 'wire-demo' }),
      events: two,
      rendering: spy,
      budget: createBudget(2),
    }),
    (error) => error.code === 'worker_protocol' && /1 decisions for 2 events/.test(error.detail),
  );
  assert.equal(sends, 0, 'the first event was not settled before the short stream was noticed');
});

// The Python child read the first line and called `.get` on it. A line that was
// `null` was an AttributeError with a traceback and an empty stdout, which is
// neither a refusal nor a decision: the parent sees exit 1 and nothing to read.
test('the Python child refuses a line that is not an object instead of crashing', () => {
  const run = (input) => spawnSync('python3', [child], { input, encoding: 'utf8' });
  for (const [label, input] of [
    ['init', 'null\n'],
    ['event', `${JSON.stringify({ kind: 'init', worker: 1, role: 'packs', permissions: ['decide'], pack: scratch(spec) })}\nnull\n`],
  ]) {
    const result = run(input);
    assert.notEqual(result.status, 0, `${label}: a refusal exits non-zero`);
    assert.match(result.stdout, /worker_protocol/, `${label}: the child says why`);
    assert.equal(result.stderr, '', `${label}: a traceback is not a refusal`);
  }
});

// The wire is a JSON line per event, and the parent built those lines with
// `JSON.stringify` in `exchange`, before the child existed. A payload with a
// cycle, or one carrying a `BigInt`, threw a TypeError out of that line - a
// stack trace from the boundary the frame calls a capability edge, on an event
// the caller handed in. #40 made the same payload a `bad_event` at the plan;
// this door was never given the guard, so the refusal is the same one, and it
// happens before a process is spawned.
test('an event whose payload JSON cannot carry is refused before the child starts', () => {
  const circular = { id: 'loop', key: 'a', class: 'serial', seq: 0, payload: {} };
  circular.payload.self = circular.payload;

  for (const event of [circular, { id: 'big', key: 'a', class: 'serial', seq: 1, payload: { n: 1n } }]) {
    assert.throws(
      () => runForeignWorker({
        id: 'wire-demo',
        // A command that would fail loudly if it were ever run, so a spawn is a
        // failure rather than a slower path to the same answer.
        command: ['node', '-e', 'process.exit(9)'],
        label: scratch(spec),
        events: [event],
        rendering: rendering(),
        budget: createBudget(2),
      }),
      (error) => error instanceof PipeRefusal && error.code === 'bad_event' && error.detail.startsWith(event.id),
    );
  }
});

test('a worker.json that is a link is refused, not read', () => {
  if (!existsSync('/dev/zero')) return;
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-worker-spec-device-'));
  symlinkSync('/dev/zero', join(dir, 'worker.json'));
  assert.throws(
    () => readWorkerSpec(dir),
    (error) => error instanceof PipeRefusal && error.code === 'bad_manifest' && /symbolic link/.test(error.detail),
  );
});

test('a decision before ready is worker_protocol even when a refusal follows', () => {
  const script = `
const lines = require('node:fs').readFileSync(0, 'utf8').split('\\n').filter((line) => line.trim());
process.stdout.write(JSON.stringify({ kind: 'decided', decision: { verdict: 'HELD', action: 'forward', reason: 'before ready' } }) + '\\n');
process.stdout.write(JSON.stringify({ kind: 'refused', code: 'bad_manifest', detail: 'late refusal' }) + '\\n');
`;
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: ['node', '-e', script],
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'worker_protocol',
  );
});

test('a worker message kind the wire does not define is worker_protocol', () => {
  const script = `
const lines = require('node:fs').readFileSync(0, 'utf8').split('\\n').filter((line) => line.trim());
process.stdout.write(JSON.stringify({ kind: 'ready', worker: 1, id: 'wire-demo' }) + '\\n');
process.stdout.write(JSON.stringify({ kind: 'log', detail: 'a private message' }) + '\\n');
`;
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: ['node', '-e', script],
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'worker_protocol',
  );
});

test('a worker label that is a dangling link is refused before the child exists', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-worker-label-link-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'pack.json'), JSON.stringify({
    schemaVersion: 1, name: 'wire-demo', description: 'a pack whose worker label is a link', version: '1.0.0', entry: 'index.mjs',
  }));
  writeFileSync(join(dir, 'index.mjs'), 'export default {};\n');
  writeFileSync(join(dir, 'worker.json'), JSON.stringify({ command: ['node', '-e', 'process.exit(0)'], label: 'gone.json' }));
  try {
    symlinkSync(join(dir, 'outside.json'), join(dir, 'gone.json'));
  } catch {
    t.skip('symlinks are not available');
    return;
  }
  assert.throws(
    () => readWorkerSpec(dir),
    (error) => error instanceof PipeRefusal && error.code === 'bad_manifest' && /link to nothing/.test(error.detail),
  );
});

test('a child that exits non-zero with only whitespace is worker_failed', () => {
  const script = "process.stdout.write('\\n'); process.exit(3);";
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: ['node', '-e', script],
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'worker_failed',
  );
});

test('a sparse worker permission list is refused before the child is spawned', () => {
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: ['node', '-e', 'process.exit(0)'],
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
      traveler: { id: 'sparse', permissions: new Array(2) },
    }),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_traveler',
  );
});

test('a worker child does not inherit the parent environment', () => {
  const previous = process.env.PIPESTRUCT_TEST_SECRET;
  process.env.PIPESTRUCT_TEST_SECRET = 'should-not-reach-the-child';
  try {
    const script = `
const lines = require('node:fs').readFileSync(0, 'utf8').split('\\n').filter((line) => line.trim());
process.stdout.write(JSON.stringify({ kind: 'ready', worker: 1, id: 'wire-demo' }) + '\\n');
for (const _ of lines.slice(1)) {
  const reason = process.env.PIPESTRUCT_TEST_SECRET ?? 'clean';
  process.stdout.write(JSON.stringify({ kind: 'decided', decision: { verdict: 'HELD', action: 'forward', reason } }) + '\\n');
}
`;
    const run = runForeignWorker({
      id: 'wire-demo',
      command: ['node', '-e', script],
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
    });
    assert.equal(run.receipts[0].reason, 'clean');
  } finally {
    if (previous === undefined) delete process.env.PIPESTRUCT_TEST_SECRET;
    else process.env.PIPESTRUCT_TEST_SECRET = previous;
  }
});

test('a sparse worker event list is refused before the child is spawned', () => {
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: ['node', '-e', 'process.exit(0)'],
      events: new Array(1),
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event',
  );
});

test('a sparse foreign worker command is refused before anything is spawned', () => {
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: new Array(2),
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_usage',
  );
});

test('a pack refusal whose code getter throws is a worker_failed refusal, not a child stack', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-worker-refusal-getter-'));
  const entry = join(dir, 'index.mjs');
  writeFileSync(entry, `
export default {
  id: 'getter-fault',
  decide() {
    throw new Proxy({}, { get() { throw new Error('boom'); } });
  },
};
`);
  const init = { kind: 'init', worker: 1, role: 'packs', permissions: ['observe', 'decide'], pack: entry };
  const event = { kind: 'event', event: { id: 'e1', class: 'serial', seq: 0, payload: {} } };
  const run = spawnSync(process.execPath, [join(root, 'src', 'worker-child.mjs'), entry], {
    input: `${JSON.stringify(init)}\n${JSON.stringify(event)}\n`,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  assert.doesNotMatch(run.stderr, /TypeError|Error:/, 'a child stack is not a refusal');
  const messages = run.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(messages[0].kind, 'ready');
  assert.equal(messages[1].kind, 'refused');
  assert.equal(messages[1].code, 'worker_failed');
});

test('a non-object line after ready is worker_protocol, not a parent TypeError', () => {
  const script = `
process.stdout.write(JSON.stringify({ kind: 'ready', worker: 1, id: 'wire-demo' }) + '\\n');
process.stdout.write('null\\n');
`;
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: ['node', '-e', script],
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'worker_protocol',
  );
});

test('a traveler id getter that throws is unknown_traveler, not a stack', () => {
  const traveler = { get id() { throw new Error('id boom'); } };
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: ['node', '-e', 'process.exit(0)'],
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
      traveler,
    }),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_traveler',
  );
});

test('a traveler assert getter that throws is unknown_traveler, not a stack', () => {
  const traveler = {
    id: 't1',
    get assert() { throw new Error('assert boom'); },
  };
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: ['node', '-e', 'process.exit(0)'],
      events: [events[0]],
      rendering: rendering(),
      budget: createBudget(2),
      fabric: {},
      traveler,
    }),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_traveler',
  );
});

test('a child refusal after a large decision still reaches the parent before exit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-worker-flush-'));
  const entry = join(dir, 'index.mjs');
  writeFileSync(entry, `
export default {
  id: 'flush-demo',
  decide() {
    return { verdict: 'HELD', action: 'forward', reason: 'x'.repeat(1000000) };
  },
};
`);
  const init = { kind: 'init', worker: 1, role: 'packs', permissions: ['observe', 'decide'], pack: entry };
  const event = { kind: 'event', event: { id: 'e1', class: 'serial', seq: 0, payload: {} } };
  const run = spawnSync(process.execPath, [join(root, 'src', 'worker-child.mjs'), entry], {
    input: `${JSON.stringify(init)}\n${JSON.stringify(event)}\n${JSON.stringify({ kind: 'nope' })}\n`,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stdout, /\{"kind":"refused","code":"worker_protocol"/, 'the refusal was on the wire before exit');
  assert.ok(run.stdout.length > 1000000, 'the decision before the refusal was not truncated');
});

test('a worker event list whose length getter throws is bad_event, not a stack', () => {
  const hostile = new Proxy([], {
    get(target, property, receiver) {
      if (property === 'length') throw new Error('length boom');
      return Reflect.get(target, property, receiver);
    },
  });
  assert.throws(
    () => runForeignWorker({
      id: 'wire-demo',
      command: ['node', '-e', 'process.exit(0)'],
      events: hostile,
      rendering: rendering(),
      budget: createBudget(2),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event',
  );
});
