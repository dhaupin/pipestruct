import test from 'node:test';
import assert from 'node:assert/strict';

import { OP_CLASS, VERDICT } from '../src/contract.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import cachePack from '../packs/public/pipe-conditional-cache/index.js';
import pacePack from '../packs/public/pipe-mutative-pace/index.js';
import coalescePack from '../packs/public/pipe-write-coalesce/index.js';

// A pack is the extension surface, so its input is hostile by assumption. The
// rule these share: a value the pack cannot read as its default is refused, not
// defaulted - because every default here is the less safe branch.
const event = (id, cls, payload, key = 'k1') => ({ id, key, class: cls, seq: 0, payload });
const refuses = (fn, code) => assert.throws(
  fn,
  (error) => error instanceof PipeRefusal && error.code === code,
);

test('an etag that would split the request it is echoed into is refused', () => {
  refuses(
    () => cachePack.decide({ event: event('c1', OP_CLASS.READ, { etag: 'abc\r\nX-Injected: 1' }), state: new Map() }),
    'bad_event',
  );
  refuses(
    () => cachePack.decide({ event: event('c2', OP_CLASS.READ, { etag: 'abc\nX-Injected: 1' }), state: new Map() }),
    'bad_event',
  );
  refuses(
    () => cachePack.decide({ event: event('c3', OP_CLASS.READ, { etag: { nested: true } }), state: new Map() }),
    'bad_event',
  );
});

test('a well-formed etag is stored and replayed as a conditional read', () => {
  const state = new Map();
  cachePack.decide({ event: event('c4', OP_CLASS.READ, { etag: '"abc123"' }), state });
  const second = cachePack.decide({ event: event('c5', OP_CLASS.READ, {}), state });
  assert.equal(second.verdict, VERDICT.SHAPED);
  assert.equal(second.extra.etag, '"abc123"');
  assert.equal(second.extra.conditional, true);
});

test('a force that is neither true nor false is refused, never coalesced', () => {
  for (const force of ['true', 'yes', 1, {}, []]) {
    refuses(
      () => coalescePack.decide({ event: event('w1', OP_CLASS.COALESCIBLE, { force }) }),
      'bad_event',
    );
  }
});

test('a boolean force still forwards alone, and its absence still merges', () => {
  const forced = coalescePack.decide({ event: event('w2', OP_CLASS.COALESCIBLE, { force: true }) });
  assert.equal(forced.verdict, VERDICT.HELD);
  assert.equal(forced.action, 'forward');

  const merged = coalescePack.decide({ event: event('w3', OP_CLASS.COALESCIBLE, { force: false }) });
  assert.equal(merged.verdict, VERDICT.SHAPED);
  assert.equal(merged.action, 'merge');
});

test('a Retry-After beyond the ceiling is clamped, and the receipt says so', () => {
  const decided = pacePack.decide({ event: event('p1', OP_CLASS.SERIAL, { retryAfter: 999_999_999 }) });
  assert.equal(decided.extra.intervalMs, 60 * 60 * 1000);
  assert.equal(decided.extra.clamped, true);
  assert.match(decided.reason, /clamped/);
});

test('a Retry-After inside the ceiling is the forge\'s own number, unclamped', () => {
  const decided = pacePack.decide({ event: event('p2', OP_CLASS.SERIAL, { retryAfter: 42 }) });
  assert.equal(decided.extra.intervalMs, 42_000);
  assert.equal(decided.extra.clamped, false);
  assert.doesNotMatch(decided.reason, /clamped/);
});

test('no Retry-After, or one that is not a positive number, falls back to the local interval', () => {
  for (const retryAfter of [undefined, 0, -5, 'soon', null]) {
    const decided = pacePack.decide({ event: event('p3', OP_CLASS.SERIAL, { retryAfter }) });
    assert.equal(decided.extra.intervalMs, 1000, `retryAfter ${retryAfter} uses the interval`);
    assert.equal(decided.extra.clamped, false);
  }
});

test('an infinite Retry-After is clamped rather than slept on forever', () => {
  const decided = pacePack.decide({ event: event('p4', OP_CLASS.SERIAL, { retryAfter: Infinity }) });
  assert.equal(decided.extra.intervalMs, 1000, 'a non-finite number is not a number');
  assert.ok(Number.isFinite(decided.extra.intervalMs));
});
