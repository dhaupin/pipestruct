import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { packFromTable } from '../src/table.mjs';
import { runForeignWorker } from '../src/worker.mjs';

// `spec/worker.md` claims a pack's decider may live in another language without
// the receipts noticing. The only way to know is to run one: the Python child
// decides, this engine settles, and the receipts are compared field for field.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const child = join(root, 'ports', 'python', 'pipestruct', 'worker.py');

const spec = {
  id: 'wire-demo',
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

test('the Python child refuses a pack that is not a table', () => {
  const packPath = scratch({ id: 'no-rules' });
  const result = spawnSync('python3', [child], {
    input: `${JSON.stringify({ kind: 'init', worker: 1, role: 'packs', permissions: ['decide'], pack: packPath })}\n`,
    encoding: 'utf8',
  });
  assert.match(result.stdout, /bad_manifest/);
});
