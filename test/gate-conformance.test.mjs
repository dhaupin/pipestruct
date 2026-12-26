// The premise, end to end: a brain writes per thought, and the forge sees as
// few calls as its own limits allow. This drives the shipped gate — classify,
// then coalesce or squash, then pace — over a burst shaped like a real run,
// and then over a transport that answers the way GitHub answers when it has
// had enough. Nothing here re-implements the gate; if the plan is wrong, the
// test is wrong in the same way the product is.

import assert from 'node:assert/strict';
import test from 'node:test';

import { planWrites, sendPlan, sendReads } from '../connectors/github-rest/gate.js';
import { IDENTITY, createClassifier } from '../src/classify.mjs';
import { OP_CLASS } from '../src/contract.mjs';
import { expire } from '../src/levers.mjs';

const R = '/repos/o/r';

// Forty logical operations: reads, label adds, issue edits, file writes on two
// refs, label removals, two force pushes, and the comments and check runs that
// have to happen one at a time.
const burst = () => [
  { id: 'op01', method: 'GET', path: `${R}/issues/7` },
  { id: 'op02', method: 'POST', path: `${R}/issues/7/labels`, payload: ['bug'] },
  { id: 'op03', method: 'PATCH', path: `${R}/issues/7`, payload: { state: 'open' } },
  { id: 'op04', method: 'POST', path: `${R}/issues/7/comments`, payload: 'step 1' },
  { id: 'op05', method: 'POST', path: `${R}/issues/7/labels`, payload: ['urgent'] },
  { id: 'op06', method: 'PATCH', path: `${R}/issues/7`, payload: { state: 'closed' } },
  { id: 'op07', method: 'PUT', path: `${R}/contents/docs/a.md?ref=main` },
  { id: 'op08', method: 'PUT', path: `${R}/issues/7/labels`, payload: ['triaged'] },
  { id: 'op09', method: 'POST', path: `${R}/issues/7/comments`, payload: 'step 2' },
  { id: 'op10', method: 'GET', path: `${R}/pulls/3` },
  { id: 'op11', method: 'PUT', path: `${R}/contents/docs/a.md?ref=main` },
  { id: 'op12', method: 'PUT', path: `${R}/contents/docs/b.md?ref=main` },
  { id: 'op13', method: 'PUT', path: `${R}/contents/docs/a.md?ref=feature` },
  { id: 'op14', method: 'POST', path: `${R}/issues/7/labels`, payload: ['wip'] },
  { id: 'op15', method: 'PATCH', path: `${R}/issues/7`, payload: { title: 'renamed' } },
  { id: 'op16', method: 'POST', path: `${R}/issues/7/comments`, payload: 'step 3' },
  { id: 'op17', method: 'DELETE', path: `${R}/issues/7/labels/wip` },
  { id: 'op18', method: 'POST', path: `${R}/git/refs`, payload: { ref: 'refs/heads/x' } },
  { id: 'op19', method: 'PATCH', path: `${R}/git/refs/heads/x`, payload: { force: true } },
  { id: 'op20', method: 'PATCH', path: `${R}/git/refs/heads/x`, payload: { force: true } },
  { id: 'op21', method: 'GET', path: `${R}/issues` },
  { id: 'op22', method: 'PATCH', path: `${R}/pulls/3`, payload: { title: 'pr' } },
  { id: 'op23', method: 'PUT', path: `${R}/issues/7/lock` },
  { id: 'op24', method: 'POST', path: `${R}/check-runs`, payload: { name: 'ci' } },
  { id: 'op25', method: 'POST', path: `${R}/issues/7/labels`, payload: ['bug'] },
  { id: 'op26', method: 'PATCH', path: `${R}/issues/7`, payload: { body: 'b' } },
  { id: 'op27', method: 'PUT', path: `${R}/contents/docs/b.md?ref=main` },
  { id: 'op28', method: 'POST', path: `${R}/issues/7/comments`, payload: 'step 4' },
  { id: 'op29', method: 'GET', path: `${R}/commits` },
  { id: 'op30', method: 'PUT', path: `${R}/contents/docs/c.md` },
  { id: 'op31', method: 'PUT', path: `${R}/contents/docs/c.md` },
  { id: 'op32', method: 'POST', path: `${R}/issues/7/comments`, payload: 'step 5' },
  { id: 'op33', method: 'DELETE', path: `${R}/issues/7/labels/wip` },
  { id: 'op34', method: 'PATCH', path: `${R}/issues/7`, payload: { state: 'open' } },
  { id: 'op35', method: 'POST', path: `${R}/issues/7/labels`, payload: ['docs'] },
  { id: 'op36', method: 'GET', path: R },
  { id: 'op37', method: 'PUT', path: `${R}/issues/7/lock` },
  { id: 'op38', method: 'POST', path: `${R}/issues/7/comments`, payload: 'step 6' },
  { id: 'op39', method: 'PUT', path: `${R}/contents/docs/a.md?ref=main` },
  { id: 'op40', method: 'PATCH', path: `${R}/pulls/3`, payload: { body: 'x' } },
];

const find = (plan, predicate) => plan.calls.find(predicate);

test('a classifier that names no known class is refused, not silently dropped', () => {
  for (const named of [undefined, 'later']) {
    const classifier = { classify: () => ({ class: named, key: null, why: 'a class the engine does not know' }) };
    assert.throws(
      () => planWrites([{ id: 'a', method: 'PATCH', path: '/x' }], { classifier }),
      (error) => error?.code === 'bad_event',
      `class ${String(named)} is refused`,
    );
  }
});

test('a coalescible write with no key is its own group, not one group named null', () => {
  const keyless = createClassifier({
    id: 'keyless',
    rules: [{
      methods: ['PATCH'],
      pattern: /^\/keyless\//,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: () => null,
      why: 'the provider names no key',
    }],
  });
  const plan = planWrites([
    { id: 'a', method: 'PATCH', path: '/keyless/a', payload: { v: 1 }, seq: 0 },
    { id: 'b', method: 'PATCH', path: '/keyless/b', payload: { v: 2 }, seq: 1 },
  ], { classifier: keyless });

  assert.deepEqual(plan.calls.map((entry) => entry.id), ['call:a', 'call:b']);
  assert.deepEqual(plan.calls.map((entry) => entry.from), [['a'], ['b']]);
  assert.deepEqual(plan.calls.map((entry) => entry.key), ['a', 'b']);
  assert.deepEqual(plan.superseded, [], 'two separate writes are not one superseded group');
});

test('forty operations become twenty calls, and every one of them is accounted for', () => {
  const plan = planWrites(burst());
  assert.equal(plan.reads.length, 5, 'five reads');
  assert.equal(plan.calls.length, 20, 'twenty physical writes');
  assert.equal(plan.superseded.length, 11, 'eleven superseded writes, each named');

  const accounted = new Set([
    ...plan.reads.flatMap((entry) => entry.from),
    ...plan.calls.flatMap((entry) => entry.from),
    ...plan.superseded,
  ]);
  for (const operation of burst()) {
    assert.ok(accounted.has(operation.id), `${operation.id} is in no call and not named as superseded`);
  }
  assert.equal(accounted.size, 40, 'nothing was lost and nothing was invented');
});

test('the five label adds become one call carrying every label', () => {
  const plan = planWrites(burst());
  const adds = plan.calls.filter((entry) => entry.key === 'labeladd:o/r#7');
  assert.equal(adds.length, 1);
  assert.equal(adds[0].class, OP_CLASS.SQUASHABLE);
  assert.deepEqual([...new Set(adds[0].payload)].sort(), ['bug', 'docs', 'urgent', 'wip']);
  assert.equal(adds[0].from.length, 5, 'all five adds are in the one call');
});

test('replacing a label set and adding to it are different keys, so neither is lost', () => {
  const plan = planWrites(burst());
  const replace = find(plan, (entry) => entry.key === 'labels:o/r#7');
  const add = find(plan, (entry) => entry.key === 'labeladd:o/r#7');
  assert.ok(replace && add);
  assert.notEqual(replace.key, add.key);
  assert.deepEqual(replace.payload, ['triaged']);
});

test('last write wins per key, and the key includes the ref the write targets', () => {
  const plan = planWrites(burst());
  const main = find(plan, (entry) => entry.key === 'file:o/r:main:docs/a.md');
  const feature = find(plan, (entry) => entry.key === 'file:o/r:feature:docs/a.md');
  const head = find(plan, (entry) => entry.key === 'file:o/r:HEAD:docs/c.md');
  assert.equal(main.from.length, 3, 'three writes to the same file on main');
  assert.equal(feature.from.length, 1, 'a different ref is a different write');
  assert.equal(head.from.length, 2, 'no ref means the default branch, and those still merge');
  assert.ok(plan.superseded.includes('op07') && plan.superseded.includes('op11'));
});

test('a force push is never coalesced across, and neither is a check run or a comment', () => {
  const plan = planWrites(burst());
  const pushes = plan.calls.filter((entry) => entry.op.path === `${R}/git/refs/heads/x`);
  assert.equal(pushes.length, 2, 'two force pushes are two calls');
  assert.deepEqual(pushes.map((entry) => entry.from), [['op19'], ['op20']]);
  for (const entry of plan.calls.filter((call) => call.op.path.endsWith('/comments') || call.op.path.endsWith('/check-runs'))) {
    assert.equal(entry.from.length, 1, 'an artifact is its own call');
  }
});

test('serial calls are spaced, and the plan keeps arrival order', () => {
  const plan = planWrites(burst(), { intervalMs: 250 });
  const serial = plan.calls.filter((entry) => entry.at !== null);
  assert.equal(serial.length, 10);
  assert.deepEqual(serial.slice(0, 3).map((entry) => entry.at), [0, 250, 500]);

  const issue = plan.calls.findIndex((entry) => entry.key === 'issue:o/r#7');
  const firstComment = plan.calls.findIndex((entry) => entry.from[0] === 'op04');
  assert.ok(issue < firstComment, 'a merged call sits where its first member arrived');
});

test('reads never enter the plan, so they never spend the content budget', () => {
  const plan = planWrites(burst());
  for (const entry of plan.calls) {
    assert.notEqual(entry.class, OP_CLASS.READ);
  }
  assert.equal(plan.reads.length, 5);
});

test("a 403 is a deferral carrying the forge's number, and it outlives the wait", async () => {
  const plan = planWrites(burst());
  const calls = [];
  const forge = (entry) => {
    calls.push(entry.id);
    return calls.length <= 3
      ? { status: 200, headers: {} }
      : { status: 403, headers: { 'retry-after': '42' } };
  };

  const { sent, deferred } = await sendPlan(plan, forge, { at: 0, maxAgeMs: 60_000 });

  assert.equal(sent.length, 3);
  assert.equal(deferred.length, 17, 'every call after the third is deferred, none are dropped');
  for (const entry of deferred) {
    assert.equal(entry.retryAfterSeconds, 42, "the forge's number, not ours");
    assert.ok(entry.expiresAt >= 42_000, 'a deferral cannot expire before the forge said to retry');
  }
  assert.equal(expire(deferred, 42_000).live.length, 17, 'still live at the moment the forge named');
  assert.equal(expire(deferred, 60_001).agedOut.length, 17, 'and a finding once it ages out');
});

test('a primary limit answers with the reset epoch, and that is a deferral too', async () => {
  const plan = planWrites([{ id: 'op01', method: 'POST', path: `${R}/issues/7/comments`, payload: 'x' }]);
  const { deferred } = await sendPlan(
    plan,
    () => ({ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1000' } }),
    { at: 0 },
  );
  assert.equal(deferred.length, 1);
  assert.equal(deferred[0].retryAfterSeconds, 1000);
});

// A merge of two writes that spend from different rows is not a merge: one call
// cannot spend from two budgets. `oneSubject` was written for this and never
// called, so a coalesce across two subject kinds charged one row for both.
test('a merge across two subject kinds is refused', () => {
  const classifier = createClassifier({
    id: 'two-rows',
    rules: [
      {
        methods: ['PATCH'],
        pattern: /^\/token\/(\d+)$/,
        class: OP_CLASS.COALESCIBLE,
        identity: IDENTITY.INFERRED,
        subject: { kind: 'token', why: 'counted per token' },
        key: () => 'same-key',
        why: 'a token-scoped edit',
      },
      {
        methods: ['PATCH'],
        pattern: /^\/account\/(\d+)$/,
        class: OP_CLASS.COALESCIBLE,
        identity: IDENTITY.INFERRED,
        subject: { kind: 'account', why: 'counted per account' },
        key: () => 'same-key',
        why: 'an account-scoped edit',
      },
    ],
  });
  assert.throws(
    () => planWrites([
      { id: 'a', method: 'PATCH', path: '/token/1', payload: { v: 1 } },
      { id: 'b', method: 'PATCH', path: '/account/1', payload: { v: 2 } },
    ], { classifier }),
    (error) => error?.code === 'bad_event' && /token and account/.test(error.detail),
  );
});

// A throttle header is a number a forge chose, and a proxy can choose a larger
// one. The pace pack caps a Retry-After at an hour because "no forge issues one
// on purpose"; the gate turned the same header into a deferral with no ceiling,
// so `x-ratelimit-reset: 99999999999` parked the call for three thousand years.
test('a throttle header cannot defer a call for longer than an hour', async () => {
  const plan = planWrites([{ id: 'c1', method: 'POST', path: `${R}/issues/7/comments`, payload: 'x' }]);
  const transport = () => ({
    status: 429,
    headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '99999999999' },
  });
  const { sent, deferred } = await sendPlan(plan, transport, { at: 1_700_000_000_000 });
  assert.equal(sent.length, 0);
  assert.equal(deferred.length, 1);
  assert.equal(deferred[0].retryAfterSeconds, 3600, 'an hour, not three thousand years');
  assert.equal(deferred[0].retryAfterAsked, 99999999999 - 1700000000, 'the header is kept, so an operator sees what was asked');
  assert.ok(deferred[0].expiresAt - deferred[0].deferredAt >= 3600 * 1000, 'the deferral still outlives the wait');
});

// A plan is a JSON wire, and the gate compared payloads by serializing them.
// A circular payload threw a TypeError out of JSON.stringify on a *named* write,
// with no operation named and no refusal code; the same payload on a coalescible
// one was never serialized at all, so it travelled until a transport choked.
const namedClassifier = () => createClassifier({
  id: 'named',
  declaredKey: (operation) => operation.headers?.['idempotency-key'] ?? null,
  rules: [
    {
      methods: ['POST'],
      pattern: /^\/repos\/[^/]+\/[^/]+\/issues\/\d+\/comments$/,
      class: OP_CLASS.SERIAL,
      identity: IDENTITY.DECLARED,
      why: 'a comment is an artifact, and the client named it',
    },
  ],
});

test('a payload the gate cannot serialize is refused at plan time, naming the operation', () => {
  const circular = { v: 1 };
  circular.self = circular;
  const named = (id) => ({ id, method: 'POST', path: `${R}/issues/7/comments`, payload: circular, headers: { 'idempotency-key': 'k1' } });
  assert.throws(
    () => planWrites([named('c0'), named('c1')], { classifier: namedClassifier() }),
    (error) => error?.code === 'bad_event' && /c0 carries a payload that cannot be serialized/.test(error.detail),
    'a circular payload used to throw a TypeError out of JSON.stringify',
  );
  assert.throws(
    () => planWrites([{ id: 'c2', method: 'PATCH', path: `${R}/issues/7`, payload: { n: 1n } }]),
    (error) => error?.code === 'bad_event' && /c2 carries a payload/.test(error.detail),
    'a coalescible payload was never serialized, so a BigInt reached the transport',
  );
});

test('a named write still drops a repeat with the same payload, and keeps a different one', () => {
  const classifier = namedClassifier();
  const comment = (id, payload) => ({ id, method: 'POST', path: `${R}/issues/7/comments`, payload, headers: { 'idempotency-key': 'k1' } });
  const same = planWrites([comment('a', { body: 'x' }), comment('b', { body: 'x' })], { classifier });
  assert.equal(same.calls.length, 1);
  assert.deepEqual(same.superseded, ['b'], 'the repeat is named, not lost');
  const different = planWrites([comment('a', { body: 'x' }), comment('b', { body: 'y' })], { classifier });
  assert.equal(different.calls.length, 2, 'a different payload is a different write');
});

test('a connector clock, max age and backoff are checked at the door', async () => {
  const plan = planWrites([{ id: 'op01', method: 'POST', path: `${R}/issues/7/comments`, payload: 'x' }]);
  const throttled = () => ({ status: 403, headers: { 'retry-after': '1' } });
  const code = (expected) => (error) => error?.code === expected;
  await assert.rejects(sendPlan(plan, throttled, { at: Symbol('at') }), code('bad_event'));
  await assert.rejects(sendPlan(plan, throttled, { maxAgeMs: Symbol('maxAge') }), code('bad_event'));
  await assert.rejects(sendPlan(plan, throttled, { backoff: null }), code('bad_event'));
  await assert.rejects(sendReads({ reads: [] }, throttled, { at: Symbol('at') }), code('bad_event'));
  await assert.rejects(sendReads({ reads: [] }, throttled, { maxAgeMs: Symbol('maxAge') }), code('bad_event'));
  await assert.rejects(sendReads({ reads: [] }, throttled, { backoff: null }), code('bad_event'));
});

test('a plan refuses an operation with no method, no path, a control character, or a bad sequence', () => {
  const code = (expected) => (error) => error?.code === expected;
  assert.throws(() => planWrites([{ id: 'no-method', path: `${R}/issues/7` }]), code('bad_event'));
  assert.throws(() => planWrites([{ id: 'no-path', method: 'GET' }]), code('bad_event'));
  assert.throws(() => planWrites([{ id: 'inject', method: 'PATCH', path: `${R}/issues/7\r\nHost: evil` }]), code('bad_event'));
  assert.throws(() => planWrites([{ id: 'bad-seq', method: 'PATCH', path: `${R}/issues/7`, seq: '7' }]), code('bad_event'));
});

test('a plan refuses a classifier answer with a key, weight, abort or subject that is not its shape', () => {
  const code = (expected) => (error) => error?.code === expected;
  const answer = (extra) => ({
    classify: () => ({
      class: 'coalescible', why: 'x', key: 'k', identity: 'inferred',
      weight: 1, weighed: false, abort: false, subject: null, immutableKey: null, ...extra,
    }),
  });
  assert.throws(() => planWrites([{ id: 'k', method: 'PATCH', path: '/x' }], { classifier: answer({ key: '' }) }), code('bad_event'));
  assert.throws(() => planWrites([{ id: 'w', method: 'PATCH', path: '/x' }], { classifier: answer({ weight: 0 }) }), code('bad_event'));
  assert.throws(() => planWrites([{ id: 'a', method: 'PATCH', path: '/x' }], { classifier: answer({ abort: 1 }) }), code('bad_event'));
  assert.throws(() => planWrites([{ id: 's', method: 'PATCH', path: '/x' }], { classifier: answer({ subject: 'token' }) }), code('bad_event'));
});

test('a backoff that throws or answers a non-wait is bad_event, not a TypeError', async () => {
  const code = (expected) => (error) => error?.code === expected;
  const plan = planWrites([{ id: 'op01', method: 'POST', path: `${R}/issues/7/comments`, payload: 'x' }]);
  for (const backoff of [() => { throw new Error('boom'); }, () => Symbol('wait'), () => 0, () => -1, () => NaN]) {
    await assert.rejects(sendPlan(plan, () => ({ status: 201 }), { backoff }), code('bad_event'));
    await assert.rejects(sendReads(planWrites([{ id: 'r', method: 'GET', path: `${R}/issues/7` }]), () => ({ status: 200 }), { backoff }), code('bad_event'));
  }
});

test('a hand-built plan is checked at the transport door, not only at the planner', async () => {
  const codec = (expected) => (error) => error?.code === expected;
  let calls = 0;
  const transport = () => { calls += 1; return { status: 201 }; };
  await assert.rejects(sendPlan({ calls: [{ id: 'x', op: { method: 'PATCH', path: '/a\r\nHost: evil' } }] }, transport), codec('bad_event'));
  await assert.rejects(sendPlan({ calls: [{ id: 'h', op: { method: 'GET', path: '/a' }, headers: { 'x-test': 'a\r\nInjected: 1' } }] }, transport), codec('bad_event'));
  await assert.rejects(sendPlan({ calls: [{ id: 'n', op: { method: 'GET', path: '/a' }, headers: { 'x:y': 'ok' } }] }, transport), codec('bad_event'));
  await assert.rejects(sendReads({ reads: [{ id: 'r', op: { method: 'GET', path: '/a\nHost: evil' } }] }, transport), codec('bad_event'));
  assert.equal(calls, 0, 'nothing reached the transport');
});
