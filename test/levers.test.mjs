import test from 'node:test';
import assert from 'node:assert/strict';

import { OP_CLASS } from '../src/contract.mjs';
import {
  coalesce,
  createBudget,
  deferEvent,
  expire,
  orderPerKey,
  pace,
  squash,
} from '../src/levers.mjs';
import { PipeRefusal } from '../src/refusals.mjs';

const coalescible = (id, key, seq = 0, payload = {}) => ({
  id,
  key,
  class: OP_CLASS.COALESCIBLE,
  seq,
  payload,
});

test('the budget refuses to overspend and reports what is left', () => {
  const budget = createBudget(2);
  assert.equal(budget.spend(), true);
  assert.equal(budget.spend(), true);
  assert.equal(budget.spend(), false);
  assert.equal(budget.spent, 2);
  assert.equal(budget.remaining, 0);
  assert.equal(budget.exhausted, true);
});

test('a budget limit must be a non-negative integer', () => {
  assert.throws(() => createBudget(-1), PipeRefusal);
  assert.throws(() => createBudget(1.5), PipeRefusal);
});

test('coalescing keeps the last write per key and names the superseded', () => {
  const { merged, superseded } = coalesce([
    coalescible('e1', 'repo:a', 1, { sha: 'one' }),
    coalescible('e2', 'repo:a', 2, { sha: 'two' }),
    coalescible('e3', 'repo:b', 3, { sha: 'three' }),
  ]);
  assert.deepEqual(merged.map((event) => event.id), ['e2', 'e3']);
  assert.deepEqual(superseded, ['e1']);
  assert.equal(merged[0].payload.sha, 'two');
});

test('coalescing refuses an event that is not coalescible', () => {
  assert.throws(
    () => coalesce([{ id: 'e1', key: 'k', class: OP_CLASS.READ }]),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event',
  );
});

test('squashing folds a group into one operation and names what it absorbed', () => {
  const { merged, absorbed } = squash([
    { id: 'e1', key: 'tree', class: OP_CLASS.SQUASHABLE, payload: ['a.md'] },
    { id: 'e2', key: 'tree', class: OP_CLASS.SQUASHABLE, payload: ['b.md'] },
  ]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].payload, ['a.md', 'b.md']);
  assert.deepEqual(absorbed, ['e1', 'e2']);
  assert.deepEqual(merged[0].squashedFrom, ['e1', 'e2']);
});

test('squashing a serial operation is a refusal, never a merge', () => {
  assert.throws(
    () => squash([{ id: 'c1', key: 'pr', class: OP_CLASS.SERIAL }]),
    (error) => error instanceof PipeRefusal && error.code === 'squash_refused',
  );
});

test('pacing makes the schedule inspectable', () => {
  const paced = pace([coalescible('e1', 'k'), coalescible('e2', 'k')], {
    intervalMs: 250,
    startAt: 1000,
  });
  assert.deepEqual(paced.map((event) => event.at), [1000, 1250]);
});

test('a deferral without a maximum age is refused', () => {
  assert.throws(
    () => deferEvent(coalescible('e1', 'k'), { at: 0 }),
    (error) => error instanceof PipeRefusal && error.code === 'no_max_age',
  );
});

test('an event that ages out is named, not deleted', () => {
  const queued = deferEvent(coalescible('e1', 'k'), { at: 0, maxAgeMs: 100 });
  const { live, agedOut } = expire([queued], 150);
  assert.equal(live.length, 0);
  assert.deepEqual(agedOut.map((event) => event.id), ['e1']);
});

test('per key ordering catches a late arrival', () => {
  assert.equal(orderPerKey([coalescible('e1', 'k', 1), coalescible('e2', 'k', 2)]).ok, true);
  assert.equal(orderPerKey([coalescible('e1', 'k', 2), coalescible('e2', 'k', 1)]).ok, false);
});
