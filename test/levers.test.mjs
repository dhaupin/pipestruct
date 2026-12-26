import test from 'node:test';
import assert from 'node:assert/strict';

import { OP_CLASS } from '../src/contract.mjs';
import {
  coalesce,
  createBudget,
  createInFlight,
  deferEvent,
  expire,
  jitter,
  orderPerKey,
  pace,
  squash,
} from '../src/levers.mjs';
import { PipeRefusal, isRefusal } from '../src/refusals.mjs';

const code = (expected) => (error) => isRefusal(error) && error.code === expected;

const coalescible = (id, key, seq = 0, payload = {}) => ({
  id,
  key,
  class: OP_CLASS.COALESCIBLE,
  seq,
  payload,
});

test('the budget refuses to overspend and reports what is left', () => {
  const budget = createBudget(2);
  assert.equal(Object.isFrozen(budget), true, 'a budget handed to a pack cannot be replaced');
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

test('a squash names a non-string key without throwing', () => {
  const { merged } = squash([
    { id: 'e1', key: Symbol('tree'), class: OP_CLASS.SQUASHABLE, payload: [] },
  ]);
  assert.equal(merged[0].id, 'squash:Symbol(tree)');
});

test('a lever returns its own frozen copy, so mutating the input cannot rewrite the result', () => {
  const payload = { value: 'one' };
  const event = coalescible('e1', 'k', 1, payload);
  const { merged } = coalesce([event]);
  assert.notEqual(merged[0].payload, payload);
  payload.value = 'two';
  assert.equal(merged[0].payload.value, 'one');

  payload.value = 'one';
  const paced = pace([event], { intervalMs: 100 });
  assert.equal(Object.isFrozen(paced[0].payload), true);
  payload.value = 'three';
  assert.equal(paced[0].payload.value, 'one');

  payload.value = 'one';
  const deferred = deferEvent(event, { at: 0, maxAgeMs: 1000 });
  assert.equal(Object.isFrozen(deferred.payload), true);
  payload.value = 'four';
  assert.equal(deferred.payload.value, 'one');
});

test('a squash copies the op, so a later mutation cannot rewrite the merged call', () => {
  const op = { method: 'PUT', path: '/x' };
  const { merged } = squash([
    { id: 'e1', key: 'tree', class: OP_CLASS.SQUASHABLE, payload: [], op },
    { id: 'e2', key: 'tree', class: OP_CLASS.SQUASHABLE, payload: [], op },
  ], { id: 'squash:tree' });
  assert.notEqual(merged[0].op, op);
  assert.equal(Object.isFrozen(merged[0].op), true);
  assert.equal(Object.isFrozen(merged[0].payload), true);
  assert.equal(Object.isFrozen(merged[0].squashedFrom), true);
  op.method = 'DELETE';
  assert.equal(merged[0].op.method, 'PUT');
});

test('a squash result is deep-frozen, so a nested op or payload cannot be rewritten through it', () => {
  const payload = { path: 'a.md' };
  const op = { method: 'PUT', body: { value: 'one' } };
  const { merged } = squash([
    { id: 'e1', key: 'tree', class: OP_CLASS.SQUASHABLE, payload: [payload], op },
  ]);
  assert.throws(() => { merged[0].key = 'other'; }, TypeError);
  assert.throws(() => { merged[0].op.body.value = 'two'; }, TypeError);
  payload.path = 'b.md';
  op.body.value = 'three';
  assert.equal(merged[0].payload[0].path, 'a.md');
  assert.equal(merged[0].op.body.value, 'one');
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

test('an expiry returns frozen copies, so a caller cannot rewrite a queue entry through the result', () => {
  const queued = { ...coalescible('e1', 'k', 1, { value: 'one' }), expiresAt: 100 };
  const { live, agedOut } = expire([queued], 150);
  const original = agedOut[0];
  assert.equal(Object.isFrozen(agedOut), true);
  assert.notEqual(original, queued);
  queued.payload.value = 'two';
  assert.equal(original.payload.value, 'one');
  assert.deepEqual(live, []);
});

test('a deadline and a sequence are each read once, so a getter cannot answer the check and the comparison differently', () => {
  let reads = 0;
  const expiring = {
    id: 'e1',
    get expiresAt() {
      reads += 1;
      return reads === 1 ? 100 : 1000;
    },
  };
  const { live, agedOut } = expire([expiring], 150);
  assert.equal(agedOut.length, 1);
  assert.equal(live.length, 0);

  let seqReads = 0;
  const early = {
    id: 'e1',
    key: 'k',
    get seq() {
      seqReads += 1;
      return seqReads === 1 ? 1 : 100;
    },
  };
  assert.equal(orderPerKey([early, { id: 'e2', key: 'k', seq: 2 }]).ok, true);
});

test('per key ordering catches a late arrival', () => {
  assert.equal(orderPerKey([coalescible('e1', 'k', 1), coalescible('e2', 'k', 2)]).ok, true);
  assert.equal(orderPerKey([coalescible('e1', 'k', 2), coalescible('e2', 'k', 1)]).ok, false);
});

// A rate limit counts calls per window; a secondary limit also counts calls open
// at once, and a bucket cannot see the difference. The cap is per subject, so one
// credential at its ceiling does not defer another credential's traffic.
test('an in-flight cap holds one row per subject and refuses to overfill it', () => {
  const gate = createInFlight({ limit: 2 });
  const alpha = { kind: 'token', value: 'ghp-alpha' };
  const beta = { kind: 'token', value: 'ghp-beta' };

  assert.equal(gate.acquire(alpha), true);
  assert.equal(gate.acquire(alpha), true);
  assert.equal(gate.acquire(alpha), false, 'the third call over the cap is refused');
  assert.equal(gate.inFlightFor(alpha), 2);
  assert.equal(gate.remaining(alpha), 0);
  assert.equal(gate.acquire(beta), true, 'another subject has its own row');
  assert.equal(gate.inFlight, 3);

  assert.equal(gate.release(alpha), true);
  assert.equal(gate.inFlightFor(alpha), 1);
  assert.equal(gate.acquire(alpha), true);
});

test('an in-flight cap needs a positive limit, a positive wait and a subject value', () => {
  for (const limit of [0, -1, 1.5, '2', null]) {
    assert.throws(() => createInFlight({ limit }), code('bad_event'), `limit ${JSON.stringify(limit)}`);
  }
  assert.throws(() => createInFlight({ limit: 1, waitMs: 0 }), code('bad_event'));
  const gate = createInFlight({ limit: 1 });
  assert.throws(() => gate.acquire({ kind: 'token', value: null }), code('bad_event'));
  assert.throws(() => gate.acquire({ kind: 'nope', value: 'x' }), code('bad_event'));
  assert.throws(() => gate.release({ kind: 'token', value: 'ghp-alpha' }), code('bad_event'));
});

// Jitter is derived from the call's own id, not a clock or a random source, so a
// replay of the same plan produces the same schedule and two calls deferred
// together retry apart.
test('jitter spreads by seed, is bounded by the ratio and replays identically', () => {
  assert.equal(jitter(10), 10, 'no ratio is no spread');
  assert.equal(jitter(10, { ratio: 0 }), 10);
  const waits = ['a', 'b', 'c', 'd'].map((seed) => jitter(10, { ratio: 0.5, seed }));
  for (const wait of waits) assert.ok(wait >= 10 && wait <= 15, `wait ${wait} is inside the band`);
  assert.ok(new Set(waits).size > 1, 'different seeds do not all land on one value');
  assert.deepEqual(waits, ['a', 'b', 'c', 'd'].map((seed) => jitter(10, { ratio: 0.5, seed })), 'a replay is identical');
  for (const ratio of [-0.1, 1.5, Number.NaN]) {
    assert.throws(() => jitter(10, { ratio }), code('bad_event'), `ratio ${ratio}`);
  }
  assert.throws(() => jitter(0), code('bad_event'));
});


test('a coalesce needs a merge key, not an empty group', () => {
  assert.throws(
    () => coalesce([{ id: 'e1', key: '', class: OP_CLASS.COALESCIBLE }]),
    (error) => error.code === 'bad_event',
  );
});

test('a non-printable limit or wait is a refusal, not a TypeError', () => {
  assert.throws(() => createBudget(1n), code('bad_event'));
  assert.throws(() => createInFlight({ limit: 1n }), code('bad_event'));
  assert.throws(() => createInFlight({ limit: 1, waitMs: 1n }), code('bad_event'));
  assert.throws(() => jitter(1n), code('bad_event'));
  assert.throws(() => jitter(1, { ratio: 1n }), code('bad_event'));
  assert.throws(() => coalesce([{ id: 1n, class: OP_CLASS.COALESCIBLE }]), code('bad_event'));
});

test('a squash id is a name, not a number smuggled into the merged event', () => {
  const event = coalescible('e1', 'a');
  assert.throws(() => squash([event], { id: 7 }), code('bad_usage'));
  assert.throws(() => squash([event], { id: '' }), code('bad_usage'));
});

test('a lever reads each event once, so a stateful class cannot answer twice', () => {
  let reads = 0;
  const event = { id: 'e1', key: 'a', payload: [] };
  Object.defineProperty(event, 'class', {
    enumerable: true,
    get() {
      reads += 1;
      return reads === 1 ? OP_CLASS.SQUASHABLE : OP_CLASS.SERIAL;
    },
  });
  const merged = squash([event]);
  assert.equal(reads, 1);
  assert.equal(merged.merged[0].class, OP_CLASS.SQUASHABLE);
});

test('a pace and a deferral refuse an event whose fields cannot be read', () => {
  const hostile = { id: 'e1', get payload() { throw new Error('boom'); } };
  assert.throws(() => pace([hostile]), code('bad_event'));
  assert.throws(() => deferEvent(hostile, { maxAgeMs: 10 }), code('bad_event'));
});

test('orderPerKey groups by a copied key and refuses one that cannot name a group', () => {
  assert.throws(
    () => orderPerKey([{ id: 'e', class: 'serial', seq: 0, key: 7 }]),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event',
  );
  let keyReads = 0;
  const event = {
    id: 'e',
    class: 'serial',
    seq: 0,
    get key() { keyReads += 1; return keyReads === 1 ? 'k' : 'changed'; },
  };
  assert.equal(orderPerKey([event]).ok, true);
  assert.equal(keyReads, 1, 'the key was copied once');
});
