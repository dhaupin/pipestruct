import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { loadPack } from '../src/packs.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { verbTable } from '../src/verbs.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const packDir = join(root, 'packs', 'public', 'pipe-secret-scan');
const rendering = () => resolveRendering(createRenderings(), 'virtual', { tier: 'private' });
const traceFile = (name, trace) => {
  const path = join(mkdtempSync(join(tmpdir(), `pipestruct-replay-${name}-`)), 'trace.json');
  writeFileSync(path, JSON.stringify(trace, null, 2));
  return path;
};

test('a replay compares the whole decision, not only its action', async () => {
  const pack = await loadPack(packDir);
  const trace = runPipe({
    pack,
    events: [{ id: 'e1', key: 'k', class: 'serial', seq: 0, payload: { ok: true } }],
    rendering: rendering(),
    budget: createBudget(10),
  }).trace;

  const same = await verbTable.replay({ tracePath: traceFile('same', trace), packDir });
  assert.equal(same.deterministic, true);

  const changed = structuredClone(trace);
  const plan = changed.entries.find((entry) => entry.phase === 'plan');
  plan.reason = 'a different reason with the same action';
  const result = await verbTable.replay({ tracePath: traceFile('changed', changed), packDir });
  assert.equal(result.deterministic, false, 'the action agreed and the reason did not');
});

test('a trace without a tier replays at the default tier rather than refusing', async () => {
  const pack = await loadPack(packDir);
  const trace = runPipe({
    pack,
    events: [{ id: 'e1', key: 'k', class: 'serial', seq: 0, payload: { ok: true } }],
    rendering: rendering(),
    budget: createBudget(10),
  }).trace;
  const copy = structuredClone(trace);
  delete copy.tier;
  const result = await verbTable.replay({ tracePath: traceFile('no-tier', copy), packDir });
  assert.equal(result.deterministic, true);
});
