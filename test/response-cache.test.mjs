// The read path and the cache. A rate limit is not the only cost: a conditional
// read answered 304 costs nothing at the forge, so the body a reader already has
// is worth keeping. These drive the shipped gate: single-flight, revalidation,
// the free 304, and the subject in the key.

import assert from 'node:assert/strict';
import test from 'node:test';

import { planWrites, sendPlan, sendReads } from '../connectors/github-rest/gate.js';
import { SUBJECT, createSubjectBudgets } from '../src/budget.mjs';
import { createResponseCache } from '../src/cache.mjs';
import { createInFlight } from '../src/levers.mjs';
import { isRefusal } from '../src/refusals.mjs';

const code = (expected) => (error) => isRefusal(error) && error.code === expected;
const token = (value) => ({ kind: SUBJECT.TOKEN, value });
const readPlan = (...paths) => planWrites(paths.map((path, index) => ({ id: `r${index}`, method: 'GET', path })));

test('two identical reads in flight are one call', async () => {
  const cache = createResponseCache();
  const plan = readPlan('/repos/o/r/issues/7');
  let calls = 0;
  const transport = async () => {
    calls += 1;
    await new Promise((resolve) => setImmediate(resolve));
    return { status: 200, headers: { etag: 'W/"v1"' }, body: { title: 'issue' } };
  };

  const [first, second] = await Promise.all([
    sendReads(plan, transport, { cache, subject: token('ghp_1') }),
    sendReads(plan, transport, { cache, subject: token('ghp_1') }),
  ]);

  assert.equal(calls, 1, 'the second read shared the first call');
  assert.equal(first.sent.length, 1);
  assert.equal(second.sent.length, 1);
  assert.deepEqual(first.sent[0].body, { title: 'issue' });
  assert.deepEqual(second.sent[0].body, { title: 'issue' });
});

test('a cached etag revalidates, and a 304 reuses the body', async () => {
  const cache = createResponseCache();
  const plan = readPlan('/repos/o/r/issues/7');
  const seen = [];
  const transport = (request) => {
    seen.push(request.headers?.['if-none-match'] ?? null);
    if (seen.length === 1) return { status: 200, headers: { etag: 'W/"v1"' }, body: { title: 'issue' } };
    return { status: 304, headers: {} };
  };

  const first = await sendReads(plan, transport, { cache, subject: token('ghp_1') });
  const second = await sendReads(plan, transport, { cache, subject: token('ghp_1') });

  assert.deepEqual(seen, [null, 'W/"v1"'], 'the second request carries the etag');
  assert.equal(first.sent[0].revalidated, undefined);
  assert.equal(second.sent[0].revalidated, true);
  assert.deepEqual(second.sent[0].body, { title: 'issue' }, 'a 304 carries no body, so the cached one is used');
  assert.equal(cache.size, 1);
});

test('a 304 with no etag to revalidate is refused', async () => {
  const cache = createResponseCache();
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 304, headers: {} }), { cache, subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a response without an etag is not cached', async () => {
  const cache = createResponseCache();
  const plan = readPlan('/repos/o/r/issues/7');
  let calls = 0;
  const transport = () => { calls += 1; return { status: 200, body: { title: 'issue' } }; };

  await sendReads(plan, transport, { cache, subject: token('ghp_1') });
  await sendReads(plan, transport, { cache, subject: token('ghp_1') });

  assert.equal(calls, 2, 'an entry that cannot be revalidated is not served');
  assert.equal(cache.size, 0);
});

test('the cache key separates subjects and folds the method case', () => {
  const cache = createResponseCache();
  assert.notEqual(
    cache.key({ subject: token('ghp_a'), method: 'GET', path: '/repos/o/r/issues/7' }),
    cache.key({ subject: token('ghp_b'), method: 'GET', path: '/repos/o/r/issues/7' }),
    "a private body is not another tenant's",
  );
  assert.equal(
    cache.key({ subject: token('ghp_a'), method: 'get', path: '/repos/o/r/issues/7' }),
    cache.key({ subject: token('ghp_a'), method: 'GET', path: '/repos/o/r/issues/7' }),
    'the method is case-insensitive',
  );
});

test('two subjects reading one path make two calls and two entries', async () => {
  const cache = createResponseCache();
  const plan = readPlan('/repos/o/r/issues/7');
  let calls = 0;
  const transport = () => { calls += 1; return { status: 200, headers: { etag: 'W/"v1"' }, body: { ok: true } }; };

  await sendReads(plan, transport, { cache, subject: token('ghp_a') });
  await sendReads(plan, transport, { cache, subject: token('ghp_b') });

  assert.equal(calls, 2);
  assert.equal(cache.size, 2);
});

test('a 304 does not spend from the budget, so a full row still revalidates', async () => {
  const cache = createResponseCache();
  const budget = createSubjectBudgets({ limit: 1, windowMs: 60_000 });
  const plan = readPlan('/repos/o/r/issues/7');
  const transport = (request) => (request.headers?.['if-none-match']
    ? { status: 304, headers: {} }
    : { status: 200, headers: { etag: 'W/"v1"' }, body: { title: 'issue' } });

  const first = await sendReads(plan, transport, { cache, budgets: budget, subject: token('ghp_1') });
  assert.equal(first.sent.length, 1);
  assert.equal(budget.peek(token('ghp_1')).spent, 1);

  const second = await sendReads(plan, transport, { cache, budgets: budget, subject: token('ghp_1') });
  assert.equal(second.sent.length, 1, 'the row is full but the conditional read is allowed');
  assert.equal(second.sent[0].revalidated, true);
  assert.equal(budget.peek(token('ghp_1')).spent, 1, 'a 304 costs nothing');

  const third = await sendReads(readPlan('/repos/o/r/issues/8'), transport, { cache, budgets: budget, subject: token('ghp_1') });
  assert.equal(third.sent.length, 0);
  assert.equal(third.deferred[0].reason, 'budget', 'a plain read that would spend is deferred');
});

test('the in-flight cap applies to reads too, and a throwing transport releases the slot', async () => {
  const gate = createInFlight({ limit: 1 });
  const plan = readPlan('/repos/o/r/issues/7');
  let active = 0;
  let peak = 0;
  const transport = async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setImmediate(resolve));
    active -= 1;
    return { status: 200, headers: { etag: 'W/"v1"' }, body: {} };
  };

  const [first, second] = await Promise.all([
    sendReads(plan, transport, { inFlight: gate, subject: token('ghp_1') }),
    sendReads(plan, transport, { inFlight: gate, subject: token('ghp_1') }),
  ]);
  assert.equal(peak, 1, 'the transport never sees more than the cap in flight');
  assert.equal([...first.deferred, ...second.deferred][0].reason, 'in-flight');
  assert.equal(gate.inFlight, 0);

  await assert.rejects(
    sendReads(plan, () => { throw new Error('boom'); }, { inFlight: gate, subject: token('ghp_1') }),
    /boom/,
  );
  assert.equal(gate.inFlight, 0, 'the slot is released on the throw path too');
});

test('the cache evicts the oldest entry at its cap', () => {
  let clock = 0;
  const cache = createResponseCache({ maxEntries: 2, now: () => clock });
  const a = cache.key({ subject: token('t'), method: 'GET', path: '/a' });
  const b = cache.key({ subject: token('t'), method: 'GET', path: '/b' });
  const c = cache.key({ subject: token('t'), method: 'GET', path: '/c' });

  cache.set(a, { etag: 'a' }); clock += 1;
  cache.set(b, { etag: 'b' }); clock += 1;
  cache.set(c, { etag: 'c' });

  assert.equal(cache.size, 2);
  assert.equal(cache.get(a), null, 'the oldest entry went');
  assert.ok(cache.get(b) && cache.get(c));
});

test('re-setting an entry makes it the most recent at the cap', () => {
  const cache = createResponseCache({ maxEntries: 2 });
  const key = (path) => cache.key({ subject: token('t'), method: 'GET', path });
  const [a, b, c] = ['/a', '/b', '/c'].map(key);
  cache.set(a, { etag: 'a1' });
  cache.set(b, { etag: 'b' });
  cache.set(a, { etag: 'a2' });
  cache.set(c, { etag: 'c' });
  assert.equal(cache.get(a)?.etag, 'a2', 'the refreshed entry stays');
  assert.equal(cache.get(b), null, 'the least recently set entry goes');
  assert.ok(cache.get(c));
});

test('a read plan and a read entry are checked before use', async () => {
  await assert.rejects(sendReads({ calls: [] }, () => ({ status: 200 }), {}), code('bad_event'), 'no reads');
  await assert.rejects(
    sendReads({ reads: [{ id: 'x' }] }, () => ({ status: 200 }), { cache: createResponseCache() }),
    code('bad_event'),
    'a cache needs a subject',
  );
  await assert.rejects(
    sendReads({ reads: [{ id: 'x' }] }, () => ({ status: 200 }), { subject: token('t') }),
    code('bad_event'),
    'a read needs an op',
  );
});

test('a conditional read answered 200 past a full row is recorded, not forgotten', async () => {
  const cache = createResponseCache();
  const budget = createSubjectBudgets({ limit: 1, windowMs: 60_000 });
  const plan = readPlan('/repos/o/r/issues/7');
  const transport = (request) => (request.headers?.['if-none-match']
    ? { status: 200, headers: { etag: 'W/"v2"' }, body: { title: 'changed' } }
    : { status: 200, headers: { etag: 'W/"v1"' }, body: { title: 'first' } });

  await sendReads(plan, transport, { cache, budgets: budget, subject: token('ghp_1') });
  assert.equal(budget.peek(token('ghp_1')).spent, 1);

  const second = await sendReads(plan, transport, { cache, budgets: budget, subject: token('ghp_1') });
  assert.equal(second.sent.length, 1, 'the conditional read was sent');
  assert.equal(second.sent[0].revalidated, undefined, 'a 200 is not a revalidation');
  assert.equal(budget.peek(token('ghp_1')).spent, 2, 'the answered call is counted even past the cap');
});

test('a cached etag carrying a control character is refused at both doors', async () => {
  const cache = createResponseCache();
  const key = cache.key({ subject: token('ghp_1'), method: 'GET', path: '/repos/o/r/issues/7' });
  assert.throws(() => cache.set(key, { etag: 'W/"v1"\r\nX-Evil: 1' }), code('bad_event'));
  assert.equal(cache.size, 0, 'a bad etag never becomes an entry');

  let answered = 0;
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => {
      answered += 1;
      return { status: 200, headers: { etag: 'W/"v1"\nX-Evil: 1' }, body: { ok: true } };
    }, { cache, subject: token('ghp_1') }),
    code('bad_event'),
  );
  assert.equal(answered, 1, 'the bad response was read, not stored');
  assert.equal(cache.size, 0);

  const custom = {
    key: () => 'k',
    get: () => ({ etag: 'W/"v1"\r\nX-Evil: 1' }),
    set: () => null,
    run: async (_key, loader) => loader({ etag: 'W/"v1"\r\nX-Evil: 1' }),
  };
  let sent = 0;
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => { sent += 1; return { status: 200 }; }, { cache: custom, subject: token('ghp_1') }),
    code('bad_event'),
  );
  assert.equal(sent, 0, 'a custom cache cannot smuggle a header into the wire');
});

test('a read and its op are copied once, so a getter cannot key one read and dial another', async () => {
  let idReads = 0;
  let methodReads = 0;
  const entry = {
    get id() {
      idReads += 1;
      return idReads === 1 ? 'r' : 'changed';
    },
    op: {
      get method() {
        methodReads += 1;
        return methodReads === 1 ? 'GET' : 'POST';
      },
      path: '/repos/o/r/issues/7',
    },
  };
  let seenMethod = null;
  const cache = {
    key: () => 'k',
    get: () => null,
    set: () => null,
    run: async (_key, load) => load(null),
  };
  const result = await sendReads({ reads: [entry] }, (request) => {
    seenMethod = request.op.method;
    return { status: 200 };
  }, { cache, subject: token('ghp_1') });
  assert.equal(result.sent[0].id, 'r');
  assert.equal(idReads, 1, 'the id was read once');
  assert.equal(seenMethod, 'GET', 'the transport saw the method the cache keyed');
  assert.equal(methodReads, 1, 'the method was read once');
});

test('a read whose id, op or method cannot be read is bad_event, not a raw error', async () => {
  const noId = { op: { method: 'GET', path: '/repos/o/r/issues/7' } };
  Object.defineProperty(noId, 'id', { get() { throw new Error('no id'); } });
  await assert.rejects(
    sendReads({ reads: [noId] }, () => ({ status: 200 }), {}),
    code('bad_event'),
  );

  const noOp = { id: 'r' };
  Object.defineProperty(noOp, 'op', { get() { throw new Error('no op'); } });
  await assert.rejects(
    sendReads({ reads: [noOp] }, () => ({ status: 200 }), {}),
    code('bad_event'),
  );

  const noMethod = { id: 'r', op: { path: '/repos/o/r/issues/7' } };
  Object.defineProperty(noMethod.op, 'method', { get() { throw new Error('no method'); } });
  await assert.rejects(
    sendReads({ reads: [noMethod] }, () => ({ status: 200 }), {}),
    code('bad_event'),
  );
});

test('a custom cache whose field cannot be read is bad_event, not a ReferenceError', async () => {
  const hostile = { key: () => 'k', get: () => null, set: () => null };
  Object.defineProperty(hostile, 'run', { get() { throw new Error('no run'); } });
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 200 }), { cache: hostile, subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a cache is read once, so a getter cannot change a method after the gate', async () => {
  let reads = 0;
  const flip = {
    get key() {
      reads += 1;
      return reads === 1 ? () => 'k' : 5;
    },
    get: () => null,
    set: () => null,
    run: async (_key, load) => load(null),
  };
  const result = await sendReads(
    readPlan('/repos/o/r/issues/7'),
    () => ({ status: 200 }),
    { cache: flip, subject: token('ghp_1') },
  );
  assert.equal(result.sent.length, 1);
  assert.equal(reads, 1, 'the cache was read once');
});

test('a cached etag that is not a string is refused, not treated as conditional', async () => {
  const custom = {
    key: () => 'k',
    get: () => ({ etag: 5 }),
    set: () => null,
    run: async (_key, load) => load(null),
  };
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 200 }), { cache: custom, subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a cache key and an entry read own fields, and a key is checked on get and delete', () => {
  const cache = createResponseCache();
  assert.throws(
    () => cache.key(Object.create({ subject: token('t'), method: 'GET', path: '/a' })),
    code('bad_event'),
    'an inherited declaration is not a cache key',
  );
  assert.equal(cache.set('k', Object.create({ etag: 'inherited' })), null, 'an inherited etag is not an entry');
  assert.equal(cache.get('k'), null);
  assert.throws(() => cache.get(null), code('bad_event'));
  assert.throws(() => cache.delete(7), code('bad_event'));
});

test('a cache key, an entry and a loader are checked before they are used', async () => {
  const cache = createResponseCache();
  assert.throws(() => cache.key(null), code('bad_event'));
  assert.throws(() => cache.set('k', null), code('bad_event'));
  assert.throws(() => cache.set('', { etag: 'x' }), code('bad_event'));
  await assert.rejects(cache.run('k', null), code('bad_event'));
  await assert.rejects(cache.run(null, () => ({ status: 200 })), code('bad_event'));
});

test('a cache key refuses a method, path or cap it cannot name', () => {
  const cache = createResponseCache();
  const subject = token('ghp_a');
  assert.throws(() => cache.key({ subject, method: Object.create(null), path: '/x' }), code('bad_event'));
  assert.throws(() => cache.key({ subject, method: 'GET', path: Object.create(null) }), code('bad_event'));
  assert.throws(() => createResponseCache({ maxEntries: Symbol('cap') }), code('bad_event'));
});

test('a cache entry status and clock are checked when it is stored', () => {
  const cache = createResponseCache();
  assert.throws(() => cache.set('k', { etag: 'x', status: Symbol('status') }), code('bad_event'));
  assert.throws(() => cache.set('k', { etag: 'x', status: 200.5 }), code('bad_event'));
  assert.throws(() => cache.set('k', { etag: 'x', status: 42 }), code('bad_event'));
  const badClock = createResponseCache({ now: () => Symbol('now') });
  assert.throws(() => badClock.set('k', { etag: 'x' }), code('bad_event'));
});

test('a cache without get or set is refused before the read path reaches it', async () => {
  const run = async (_key, loader) => loader(null);
  for (const cache of [
    { key: () => 'k', run },
    { key: () => 'k', run, get: () => null },
    { key: () => 'k', run, set: () => null },
  ]) {
    await assert.rejects(
      sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 200 }), { cache, subject: token('t') }),
      code('bad_event'),
      'a cache the read path will call is checked for every method it calls',
    );
  }
});

test('a cache key or entry whose fields cannot be read is refused, not a stack', () => {
  const cache = createResponseCache();
  const hidden = new Proxy({}, { ownKeys() { throw new Error('no keys'); } });
  assert.throws(() => cache.key(hidden), code('bad_event'));
  assert.throws(() => cache.key({ subject: hidden, method: 'GET', path: '/x' }), code('bad_event'));
  assert.throws(() => cache.set('k', hidden), code('bad_event'));

  const noClock = createResponseCache({ now: () => { throw new Error('no clock'); } });
  assert.throws(() => noClock.set('k', { etag: 'x' }), code('bad_event'));
});

test('the gate revalidates with the entry it read, not with whatever the flight was handed', async () => {
  const readEntry = { etag: 'W/"read"', body: { title: 'read' }, status: 200 };
  const flightEntry = { etag: 'W/"flight"', body: { title: 'flight' }, status: 200 };
  let sentEtag = null;
  const cache = {
    key: () => 'k',
    get: () => readEntry,
    set: () => null,
    run: async (_key, loader) => loader(flightEntry),
  };
  const result = await sendReads(
    readPlan('/repos/o/r/issues/7'),
    (request) => {
      sentEtag = request.headers?.['if-none-match'] ?? null;
      return { status: 304, headers: { etag: sentEtag } };
    },
    { cache, subject: token('t') },
  );
  assert.equal(sentEtag, 'W/"read"', 'the validator came from the entry the gate read');
  assert.deepEqual(result.sent[0].body, { title: 'read' }, 'the receipt body came from that same entry');
});

test('a 304 answered without a validator is refused, even when the cache holds an entry', async () => {
  const cache = {
    key: () => 'k',
    get: () => ({ body: { title: 'no etag' }, status: 200 }),
    set: () => null,
    run: async (_key, loader) => loader(null),
  };
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 304, headers: {} }), { cache, subject: token('t') }),
    code('bad_event'),
  );
});

test('a cache entry is copied once, so its body and status cannot change between store and receipt', async () => {
  let bodyReads = 0;
  let statusReads = 0;
  const cachedEntry = {
    etag: 'W/"v1"',
    get body() {
      bodyReads += 1;
      return bodyReads === 1 ? { title: 'first' } : { title: 'second' };
    },
    get status() {
      statusReads += 1;
      return statusReads === 1 ? 200 : 500;
    },
  };
  let stored = null;
  const cache = {
    key: () => 'k',
    get: () => cachedEntry,
    set: (_key, entry) => { stored = { ...entry }; },
    run: async (_key, loader) => loader(cachedEntry),
  };
  const result = await sendReads(
    readPlan('/repos/o/r/issues/7'),
    () => ({ status: 304, headers: { etag: 'W/"v1"' } }),
    { cache, subject: token('t') },
  );
  assert.equal(bodyReads, 1, 'the body was read once');
  assert.equal(statusReads, 1, 'the status was read once');
  assert.deepEqual(result.sent[0].body, { title: 'first' });
  assert.deepEqual(stored.body, { title: 'first' });
});

test('a custom cache key that is not a string is refused by the read path', async () => {
  const custom = {
    key: () => Symbol('key'),
    get: () => null,
    set: () => null,
    run: async (_key, loader) => loader(null),
  };
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 200 }), { cache: custom, subject: token('t') }),
    code('bad_event'),
  );
});

test('a cache key refuses a subject with no value, because null is every tenant at once', () => {
  const cache = createResponseCache();
  assert.throws(
    () => cache.key({ subject: { kind: SUBJECT.TOKEN, value: null }, method: 'GET', path: '/a' }),
    code('bad_event'),
  );
});

test('a loader that asks for its own key joins the flight instead of recursing', async () => {
  const cache = createResponseCache();
  let nested;
  const outer = cache.run('k', async () => {
    nested = cache.run('k', async () => 'inner');
    return 'outer';
  });
  assert.equal(await outer, 'outer');
  assert.equal(await nested, 'outer');
});

test('a 304 keeps the body that the etag it validated belongs to', async () => {
  const cache = createResponseCache();
  const plan = readPlan('/repos/o/r/issues/7');
  const key = cache.key({ subject: token('ghp_1'), method: 'GET', path: '/repos/o/r/issues/7' });
  cache.set(key, { etag: 'A', body: { v: 'A' }, status: 200 });

  let release;
  const transport = () => new Promise((resolve) => { release = resolve; });
  const first = sendReads(plan, transport, { cache, subject: token('ghp_1') });
  await new Promise((resolve) => setImmediate(resolve));
  cache.set(key, { etag: 'B', body: { v: 'B' }, status: 200 });
  const second = sendReads(plan, transport, { cache, subject: token('ghp_1') });
  release({ status: 304, headers: { etag: 'A' } });

  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.sent[0].body.v, 'A');
  assert.equal(b.sent[0].body.v, 'A', 'the 304 validated A, not the B body this caller read before joining');
});

test('a throwing read transport is a transport_failed refusal', async () => {
  await assert.rejects(
    sendReads(planWrites([{ id: 'r', method: 'GET', path: '/repos/o/r/issues/7' }]),
      () => { throw new Error('wire down'); }, { subject: token('ghp_1') }),
    code('transport_failed'),
  );
});

test('a caller that joined after eviction still uses the flight 304', async () => {
  const cache = createResponseCache();
  const path = '/repos/o/r/issues/7';
  const subject = token('ghp_1');
  const plan = readPlan(path);
  const key = cache.key({ subject, method: 'GET', path });
  await sendReads(plan, () => ({ status: 200, headers: { etag: 'W/"v1"' }, body: { title: 'issue' } }), { cache, subject });

  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let started;
  const began = new Promise((resolve) => { started = resolve; });
  let calls = 0;
  const transport = async (request) => {
    calls += 1;
    if (request.headers?.['if-none-match']) {
      cache.delete(key);
      started();
      await held;
      return { status: 304, headers: { etag: 'W/"v1"' } };
    }
    return { status: 200, headers: { etag: 'W/"v1"' }, body: { title: 'issue' } };
  };

  const first = sendReads(plan, transport, { cache, subject });
  await began;
  const second = sendReads(plan, transport, { cache, subject });
  release();
  const [one, two] = await Promise.all([first, second]);
  assert.equal(calls, 1, 'the flight made one call');
  assert.equal(one.sent[0].revalidated, true);
  assert.equal(two.sent[0].revalidated, true, 'the joined caller used the flight validator');
  assert.deepEqual(two.sent[0].body, { title: 'issue' });
});

test('a failed cache store does not evict the entry it was replacing', () => {
  const cache = createResponseCache({ maxEntries: 1 });
  const key = cache.key({ subject: token('ghp_1'), method: 'GET', path: '/repos/o/r/issues/7' });
  cache.set(key, { etag: 'W/"v1"', body: { title: 'issue' } });
  const hostile = new Proxy({}, { ownKeys() { throw new Error('boom'); } });
  assert.throws(() => cache.set(key, { etag: 'W/"v2"', body: hostile }), (error) => error.code === 'bad_event');
  assert.equal(cache.get(key).etag, 'W/"v1"', 'the previous entry survived the failed store');
});

test('a custom cache flight with a throwing body is bad_event, not a stack', async () => {
  const cache = {
    key: () => 'k',
    get: () => ({ etag: 'W/"v1"' }),
    set: () => {},
    run: async () => ({
      cached: { etag: 'W/"v1"', status: 200, body: new Proxy({}, { ownKeys() { throw new Error('boom'); } }) },
      response: { status: 304, headers: { etag: 'W/"v1"' } },
    }),
  };
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 200 }), { cache, subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a custom cache flight that returns no response is bad_event, not a stack', async () => {
  const cache = { key: () => 'k', get: () => null, set: () => {}, run: async () => null };
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 200 }), { cache, subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a custom cache flight with a throwing response is bad_event, not a stack', async () => {
  const cache = {
    key: () => 'k', get: () => null, set: () => {},
    run: async () => ({ cached: null, get response() { throw new Error('boom'); } }),
  };
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 200 }), { cache, subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a flight hands its loader the entry held when the flight started', async () => {
  const cache = createResponseCache({ maxEntries: 1 });
  cache.set('k', { etag: 'W/"A"', body: { v: 'A' }, status: 200 });
  let seen;
  const flight = cache.run('k', (entry) => { seen = entry; return 'done'; });
  cache.delete('k');
  assert.equal(await flight, 'done');
  assert.equal(seen?.etag, 'W/"A"', 'the loader saw the entry the flight started with');
});

test('a cache whose get is async is bad_event, not an entry that answers nothing', async () => {
  const cache = {
    key: () => 'k',
    get: async () => ({ etag: 'W/"v1"' }),
    set: () => {},
    run: async (_key, load) => load(),
  };
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 200 }), { cache, subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a cache whose set is async is bad_event, and its rejection is disowned', async () => {
  const cache = {
    key: () => 'k',
    get: () => null,
    set: async () => { throw new Error('store down'); },
    run: async (_key, load) => load(),
  };
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 200, headers: { etag: 'W/"v1"' } }), { cache, subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a transport that returns no response is bad_event, not a sent call with no reply', async () => {
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => null, { subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a transport response without a whole-number status is bad_event', async () => {
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: '200' }), { subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a transport response with array headers is bad_event', async () => {
  await assert.rejects(
    sendReads(readPlan('/repos/o/r/issues/7'), () => ({ status: 200, headers: [] }), { subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a write transport that returns no response is bad_event, not a spent write with no reply', async () => {
  await assert.rejects(
    sendPlan(planWrites([{ id: 'w1', method: 'POST', path: '/repos/o/r/issues' }]), () => null, { subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('a write transport response without a whole-number status is bad_event', async () => {
  await assert.rejects(
    sendPlan(planWrites([{ id: 'w1', method: 'POST', path: '/repos/o/r/issues' }]), () => ({ status: '201' }), { subject: token('ghp_1') }),
    code('bad_event'),
  );
});
