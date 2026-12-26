import test from 'node:test';
import assert from 'node:assert/strict';

import github from '../connectors/github-rest/index.js';
import { createGithubForge } from '../examples/github-forge/index.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createTokenBucket } from '../services/token-bucket/index.js';

const forwardEverything = {
  id: 'forward-everything',
  decide: ({ event }) => ({ verdict: 'HELD', action: 'forward', reason: 'allowed', key: event.key ?? null }),
};

const event = (id, key, extra = {}) => ({
  id,
  key,
  class: 'serial',
  seq: 0,
  payload: { path: `/repos/acme/widgets/issues/${id}`, method: 'PATCH', ...extra },
});

test('the connector shapes a request and never reads a token it was not given', () => {
  const request = github.build({ event: event('e1', 'k') });
  assert.equal(request.method, 'PATCH');
  assert.equal(request.url, 'https://api.github.com/repos/acme/widgets/issues/e1');
  assert.equal(request.headers.accept, 'application/vnd.github+json');
  assert.equal(request.headers.authorization, undefined);
});

test('the connector carries an etag as a conditional header, so a 304 is cheap', () => {
  const request = github.build({ event: event('e1', 'k', { etag: 'W/"abc"' }), token: 't' });
  assert.equal(request.headers['if-none-match'], 'W/"abc"');
  assert.equal(request.headers.authorization, 'Bearer t');
});

test('the connector refuses to send without a transport, and names why', () => {
  assert.throws(
    () => github.send({ request: github.build({ event: event('e1', 'k') }) }),
    (error) => error instanceof PipeRefusal && error.code === 'unimplemented_transport',
  );
});

test('a bucket of one lets one call through and defers the next by name', () => {
  let clock = 0;
  const forge = createGithubForge({ capacity: 1, refillPerSecond: 0, now: () => clock });
  const { receipts, outbox } = forge.run({
    pack: forwardEverything,
    events: [event('e1', 'a'), event('e2', 'b')],
  });

  assert.equal(outbox.length, 1, 'exactly one request left the frame');
  assert.equal(receipts[0].action, 'forward');
  assert.equal(receipts[1].action, 'defer');
  assert.equal(receipts[1].verdict, 'BOUNDED');
  assert.equal(receipts[1].reason, 'paced, no token');

  clock = 5000;
  const second = forge.run({ pack: forwardEverything, events: [event('e3', 'c')] });
  assert.equal(second.outbox.length, 1, 'the token refilled and the next call went out');
});

test('a paced deferral never spends the budget, because no call was made', () => {
  const forge = createGithubForge({ capacity: 0, refillPerSecond: 0 });
  const { receipts } = forge.run({
    pack: forwardEverything,
    events: [event('e1', 'a')],
    budget: 1,
  });

  assert.equal(receipts[0].action, 'defer');
  assert.equal(receipts[0].verdict, 'BOUNDED');
  const after = forge.run({ pack: forwardEverything, events: [event('e2', 'b')], budget: 1 });
  assert.equal(after.receipts[0].reason, 'paced, no token', 'the budget was never touched');
});

test('three writes of one key become one call, and the bucket is charged once', () => {
  const forge = createGithubForge({ capacity: 1, refillPerSecond: 0 });
  const { receipts, outbox } = forge.run({
    pack: {
      id: 'coalesce',
      decide: () => ({ verdict: 'SHAPED', action: 'merge', reason: 'writes coalesce' }),
    },
    events: [
      { id: 'e1', key: 'k', class: 'coalescible', seq: 0, payload: { path: '/repos/a/b', method: 'PATCH' } },
      { id: 'e2', key: 'k', class: 'coalescible', seq: 1, payload: { path: '/repos/a/b', method: 'PATCH' } },
      { id: 'e3', key: 'k', class: 'coalescible', seq: 2, payload: { path: '/repos/a/b', method: 'PATCH' } },
    ],
  });

  assert.equal(outbox.length, 1, 'one request for three writes');
  assert.equal(outbox[0].url, 'https://api.github.com/repos/a/b');
  assert.equal(receipts.at(-1).action, 'forward');
  assert.match(receipts.at(-1).reason, /coalesced 3 writes/);
});

test('flush sends what the frame decided, in order, and treats 304 as a success', async () => {
  const forge = createGithubForge({ capacity: 5, refillPerSecond: 0 });
  forge.run({
    pack: forwardEverything,
    events: [event('e1', 'a', { etag: 'W/"x"' }), event('e2', 'b')],
  });

  const calls = [];
  const results = await forge.flush({
    fetch: async (url, init) => {
      calls.push({ url, init });
      return { status: init.headers['if-none-match'] ? 304 : 200 };
    },
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://api.github.com/repos/acme/widgets/issues/e1');
  assert.equal(results[0].notModified, true);
  assert.equal(results[1].status, 200);
  assert.equal(forge.outbox.length, 0, 'flush drains the outbox');
});

test('a bucket that is not started does not leave a timer behind', () => {
  const bucket = createTokenBucket({ capacity: 1 });
  assert.equal(bucket.running, false);
  bucket.start();
  assert.equal(bucket.running, true);
  bucket.stop();
  assert.equal(bucket.running, false);
});

// A take is an increment, the same rule the budget keeps. A negative count
// mints tokens above the ceiling, so one call buys a burst, and a burst is the
// one thing a bucket exists to prevent.
test('a take cannot be a refund, so the bucket keeps its ceiling', () => {
  let clock = 0;
  const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 0, now: () => clock });

  for (const n of [-100, 0, 0.5, NaN, '1', null, Symbol('take')]) {
    assert.throws(() => bucket.take(n), (error) => error instanceof PipeRefusal && error.code === 'bad_spend',
      `a take of ${String(n)} is not a number of calls`);
  }
  assert.equal(bucket.tokens, 2, 'the refused takes did not touch the ceiling');

  let granted = 0;
  while (bucket.take(1)) granted += 1;
  assert.equal(granted, 2, 'a capacity of two grants two calls and not a burst');
});

test('a bucket refuses a configuration that is not a pace', () => {
  for (const bad of [
    { capacity: -1 },
    { capacity: 2.5 },
    { capacity: '2' },
    { refillPerSecond: -1 },
    { refillPerSecond: NaN },
    { refillPerSecond: Infinity },
    { now: 5 },
    { now: () => NaN },
    { now: () => Infinity },
    { now: () => { throw new Error('boom'); } },
  ]) {
    assert.throws(() => createTokenBucket(bad), (error) => error instanceof PipeRefusal && error.code === 'bad_event',
      `expected a refusal for ${JSON.stringify(bad)}`);
  }
  assert.equal(createTokenBucket({ capacity: 0, refillPerSecond: 0 }).take(1), false, 'a closed bucket is a real bucket');
});

test('a released token returns to the ceiling and never above it', () => {
  const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 0, now: () => 0 });
  assert.equal(bucket.take(1), true);
  assert.equal(bucket.tokens, 1);
  bucket.release(1);
  assert.equal(bucket.tokens, 2);
  bucket.release(99);
  assert.equal(bucket.tokens, 2, 'a release cannot grow a bucket past its ceiling');
  assert.throws(() => bucket.release(0), (error) => error instanceof PipeRefusal && error.code === 'bad_spend');
});
