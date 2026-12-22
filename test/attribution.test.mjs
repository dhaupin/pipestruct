import test from 'node:test';
import assert from 'node:assert/strict';

import { createFabric } from '../src/fabric.mjs';
import { LAYER } from '../src/layers.mjs';
import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { audit, createTrace, fromJSON } from '../src/trace.mjs';

const pack = {
  id: 'pipe-named',
  decide: ({ event }) => ({ verdict: 'HELD', action: 'forward', reason: 'allowed', key: event.key ?? null }),
};

const events = [
  { id: 'e1', key: 'k', class: 'serial', seq: 0, payload: { n: 1 } },
  { id: 'e2', key: 'k', class: 'serial', seq: 1, payload: { n: 2 } },
];

const run = ({ traveler = null, budget = 10 } = {}) => {
  const renderings = createRenderings();
  return runPipe({
    pack,
    events,
    rendering: resolveRendering(renderings, 'virtual', { tier: 'private' }),
    budget: createBudget(budget),
    tier: 'private',
    traveler,
  });
};

test('every receipt names the consumer, the capability and the budget line', () => {
  const { receipts } = run();
  for (const receipt of receipts) {
    assert.equal(receipt.attribution.consumer, 'pipe-named');
    assert.equal(receipt.attribution.capability, 'pipe:pipe-named');
    assert.equal(receipt.attribution.budget, 10);
    assert.equal(typeof receipt.attribution.remaining, 'number');
  }
});

test('the remaining line falls by one per forward and never goes negative', () => {
  const { receipts } = run({ budget: 2 });
  assert.deepEqual(receipts.map((r) => r.attribution.remaining), [1, 0]);
});

test('a traveler is the consumer when a fabric is in play, and the pipe is not', () => {
  const fabric = createFabric();
  fabric.object({ kind: 'pipe', id: 'pipe-named' });
  fabric.group({ id: 'tenant-a', permissions: ['observe', 'decide'], objects: ['pipe:pipe-named'] });
  const traveler = fabric.init({ id: 'tenant-a-runner', layer: LAYER.PACKS, groups: ['tenant-a'] });

  const { receipts } = run({ traveler });
  assert.equal(receipts[0].attribution.consumer, 'tenant-a-runner');
  assert.equal(receipts[0].attribution.capability, 'pipe:pipe-named');
});

test('the trace plan carries the attribution, so an offline audit can check it', () => {
  const { trace } = run();
  const plan = trace.entries.find((entry) => entry.phase === 'plan');
  assert.equal(plan.attribution.consumer, 'pipe-named');
});

test('a forward without attribution is a LEAKED finding, and the finding names it', () => {
  const { trace } = run();
  const stripped = JSON.parse(JSON.stringify(trace));
  for (const entry of stripped.entries) delete entry.attribution;

  const result = audit(fromJSON(stripped));
  assert.equal(result.verdict, 'LEAKED');
  assert.ok(result.findings.some((f) => f.detail === 'forwarded without consumer, capability, budget'));
});

test('a forward that names a consumer but no capability or budget is still unattributed', () => {
  const { trace } = run();
  const stripped = JSON.parse(JSON.stringify(trace));
  for (const entry of stripped.entries) {
    if (entry.attribution) entry.attribution = { consumer: entry.attribution.consumer };
  }

  const result = audit(fromJSON(stripped));
  assert.equal(result.verdict, 'LEAKED');
  assert.ok(result.findings.some((f) => f.property === 5 && f.detail === 'forwarded without capability, budget'));
});

test('a deferral is not required to name a consumer, because nothing was spent', () => {
  const trace = createTrace({ pipe: 'p', tier: 'private', budget: 0 });
  trace.plan({ event: 'e1', key: 'k', class: 'serial', seq: 0, action: 'defer', verdict: 'BOUNDED', reason: 'budget exhausted, deferred' });
  trace.settle('e1', { deferred: true, reason: 'budget exhausted, deferred' });

  const result = audit(trace.toJSON());
  assert.equal(result.ok, true, JSON.stringify(result.findings));
});
