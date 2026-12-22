import test from 'node:test';
import assert from 'node:assert/strict';

import { ACTION, OP_CLASS, VERDICT, decision } from '../src/contract.mjs';
import { createBudget, coalesce, squash, orderPerKey } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { createTrace } from '../src/trace.mjs';
import { runPipe } from '../src/harness.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import coalescePack from '../packs/public/pipe-write-coalesce/index.js';
import squashPack from '../packs/public/pipe-tree-squash/index.js';
import pacePack from '../packs/public/pipe-mutative-pace/index.js';

// The property tests below are the contract. Each test states the property, then
// states the failure it forbids, so a green run means the failure is refused
// rather than merely absent.

const virtual = () => resolveRendering(createRenderings(), 'virtual', { tier: 'staging' });

test('property 1, conservation: nothing vanishes, every decision has a reason', () => {
  const events = [
    { id: 'a1', key: 'k', class: OP_CLASS.COALESCIBLE, seq: 0 },
    { id: 'a2', key: 'k', class: OP_CLASS.COALESCIBLE, seq: 1 },
  ];
  const result = runPipe({
    pack: coalescePack,
    events,
    rendering: virtual(),
    budget: createBudget(10),
  });

  const planned = result.trace.entries.filter((entry) => entry.phase === 'plan');
  assert.equal(planned.length, events.length);
  assert.ok(planned.every((entry) => typeof entry.reason === 'string' && entry.reason.length > 0));

  const accountedFor = new Set([
    ...result.trace.entries.filter((entry) => entry.phase === 'settle').map((entry) => entry.event),
    ...planned.filter((entry) => entry.action === ACTION.MERGE).map((entry) => entry.event),
  ]);
  for (const event of events) assert.ok(accountedFor.has(event.id), `${event.id} vanished`);
});

test('property 2, last write wins: the key forwards once, with the final value', () => {
  const { merged, superseded } = coalesce([
    { id: 'b1', key: 'k', class: OP_CLASS.COALESCIBLE, seq: 0, payload: { sha: 'one' } },
    { id: 'b2', key: 'k', class: OP_CLASS.COALESCIBLE, seq: 1, payload: { sha: 'two' } },
    { id: 'b3', key: 'k', class: OP_CLASS.COALESCIBLE, seq: 2, payload: { sha: 'three' } },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].payload.sha, 'three');
  assert.deepEqual(superseded, ['b1', 'b2']);

  // The failure this forbids: a stale value surviving as the final effect.
  assert.notEqual(merged[0].payload.sha, 'one');
});

test('property 3, idempotence: one effect per delivery identity', () => {
  const events = [{ id: 'c1', key: 'k', class: OP_CLASS.SERIAL, seq: 0 }];
  const run = () =>
    runPipe({ pack: pacePack, events, rendering: virtual(), budget: createBudget(10) });
  assert.deepEqual(run().trace, run().trace);

  const settles = run().trace.entries.filter((entry) => entry.phase === 'settle');
  assert.equal(new Set(settles.map((entry) => entry.event)).size, settles.length);
});

test('property 4, budget boundedness: forwards never exceed the budget', () => {
  const events = Array.from({ length: 6 }, (_, index) => ({
    id: `d${index + 1}`,
    key: `pr:${index + 1}`,
    class: OP_CLASS.SERIAL,
    seq: index,
  }));
  const result = runPipe({
    pack: pacePack,
    events,
    rendering: virtual(),
    budget: createBudget(3),
  });
  const forwards = result.receipts.filter((row) => row.outcome === 'virtual');
  assert.equal(forwards.length, 3);

  // The failure this forbids: spending past the limit, or dropping the rest.
  assert.equal(result.receipts.filter((row) => row.verdict === VERDICT.BOUNDED).length, 3);
  assert.equal(result.queue.length, 3);
});

test('property 5, ordering per key: the effect order matches the arrival order', () => {
  const events = [
    { id: 'e1', key: 'pr:1', class: OP_CLASS.SERIAL, seq: 0 },
    { id: 'e2', key: 'pr:1', class: OP_CLASS.SERIAL, seq: 1 },
    { id: 'e3', key: 'pr:1', class: OP_CLASS.SERIAL, seq: 2 },
  ];
  const result = runPipe({
    pack: pacePack,
    events,
    rendering: virtual(),
    budget: createBudget(10),
  });
  const forwarded = result.receipts
    .filter((row) => row.outcome === 'virtual')
    .map((row) => row.event);
  assert.deepEqual(forwarded, ['e1', 'e2', 'e3']);
  assert.equal(orderPerKey(events).ok, true);

  // The failure this forbids: a late arrival overtaking an earlier one.
  assert.equal(
    orderPerKey([
      { id: 'x1', key: 'k', class: OP_CLASS.SERIAL, seq: 2 },
      { id: 'x2', key: 'k', class: OP_CLASS.SERIAL, seq: 1 },
    ]).ok,
    false,
  );
});

test('the squash refuses to merge what cannot be merged', () => {
  assert.throws(
    () => squash([{ id: 'f1', key: 't', class: OP_CLASS.SERIAL }]),
    (error) => error instanceof PipeRefusal && error.code === 'squash_refused',
  );
  assert.throws(
    () => squashPack.decide({ event: { id: 'f2', key: 't', class: OP_CLASS.SERIAL } }),
    (error) => error instanceof PipeRefusal && error.code === 'squash_refused',
  );
});

test('a pipe that cannot name its reason cannot decide', () => {
  assert.throws(
    () => decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: '' }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_decision',
  );
});

test('a trace is written before the effect, never assembled after', () => {
  const trace = createTrace({ pipe: 'p', tier: 'staging', budget: 1 });
  trace.plan({ event: 'g1', key: 'k', class: OP_CLASS.SERIAL, seq: 0, action: ACTION.FORWARD, reason: 'r' });
  assert.equal(trace.entries.length, 1);
  assert.equal(trace.entries[0].phase, 'plan');
  trace.settle('g1', { ok: true, rendering: 'virtual' });
  assert.deepEqual(trace.entries.map((entry) => entry.phase), ['plan', 'settle']);
});
