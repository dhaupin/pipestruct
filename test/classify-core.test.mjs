// The classifier is an engine with providers, not a GitHub function. These
// tests are about the seam: what any provider gets for free, what it may not
// do, and what two very different providers look like through the same lens.
//
// GitHub has no idempotency keys, so every identity is inferred from the route.
// Stripe names its own writes, and uses POST for both create and update. If the
// engine were shaped around either one, the other would need a fork.

import assert from 'node:assert/strict';
import test from 'node:test';

import { githubRest } from '../classifiers/github-rest.mjs';
import { stripeRest } from '../classifiers/stripe.mjs';
import { IDENTITY, backoffFromHeaders, createClassifier } from '../src/classify.mjs';
import { OP_CLASS } from '../src/contract.mjs';
import { planWrites } from '../connectors/github-rest/gate.js';

const rule = (over = {}) => ({
  methods: ['PATCH'],
  pattern: /^\/things\/(\d+)$/,
  class: OP_CLASS.COALESCIBLE,
  identity: IDENTITY.INFERRED,
  key: (m) => `thing:${m[1]}`,
  why: 'a thing edit is last-write-wins',
  ...over,
});

test('a provider is data, and the engine refuses data that could lose a write', () => {
  const refuses = (manifest, code) => assert.throws(
    () => createClassifier(manifest),
    (error) => error.code === code,
    `expected ${code}`,
  );

  refuses({ rules: [rule()] }, 'bad_manifest');
  refuses({ id: 'x' }, 'bad_manifest');
  refuses({ id: 'x', rules: [rule({ methods: ['GET'] })] }, 'bad_manifest');
  refuses({ id: 'x', rules: [rule({ pattern: /things/g })] }, 'bad_manifest');
  refuses({ id: 'x', rules: [rule({ class: 'eventually' })] }, 'bad_manifest');
  refuses({ id: 'x', rules: [rule({ class: Symbol('eventually') })] }, 'bad_manifest');
  refuses({ id: 'x', rules: [rule({ why: '' })] }, 'bad_manifest');
  refuses({ id: 'x', rules: [], reads: 'GET' }, 'bad_manifest');
  refuses({ id: 'x', rules: [], reads: [null] }, 'bad_manifest');
  refuses({ id: 'x', rules: [], reads: ['POST'] }, 'bad_manifest');

  // A merge without a named identity is a wish, not a rule.
  refuses({ id: 'x', rules: [rule({ identity: undefined })] }, 'schema_violation');
  refuses({ id: 'x', rules: [rule({ key: undefined })] }, 'schema_violation');
});

test('the safe default is not configurable', () => {
  const engine = createClassifier({ id: 'x', rules: [], defaultClass: OP_CLASS.COALESCIBLE });
  assert.equal(engine.classify({ method: 'POST', path: '/anything' }).class, OP_CLASS.SERIAL);
  assert.equal(engine.classify({ method: 'POST', path: '/anything' }).retrySafe, false);
});

test('GitHub infers every identity from the route, so an artifact is never retry-safe', () => {
  const edit = githubRest.classify({ method: 'PATCH', path: '/repos/o/r/issues/7' });
  assert.equal(edit.class, OP_CLASS.COALESCIBLE);
  assert.equal(edit.identity, IDENTITY.INFERRED);
  assert.equal(edit.key, 'issue:o/r#7');
  assert.equal(edit.retrySafe, true, 'a repeat of the same edit is the same edit');

  const comment = githubRest.classify({ method: 'POST', path: '/repos/o/r/issues/7/comments' });
  assert.equal(comment.class, OP_CLASS.SERIAL);
  assert.equal(comment.key, null);
  assert.equal(comment.retrySafe, false, 'a repeat of a comment is a second comment');
});

test('Stripe uses POST for both create and update, and the route decides which', () => {
  const create = stripeRest.classify({ method: 'POST', path: '/v1/customers' });
  assert.equal(create.class, OP_CLASS.SERIAL);
  assert.equal(create.retrySafe, false);

  const update = stripeRest.classify({ method: 'POST', path: '/v1/customers/cus_1' });
  assert.equal(update.class, OP_CLASS.COALESCIBLE);
  assert.equal(update.key, 'stripe:customers:cus_1');
  assert.equal(update.retrySafe, true);

  const transition = stripeRest.classify({ method: 'POST', path: '/v1/payment_intents/pi_1/confirm' });
  assert.equal(transition.class, OP_CLASS.SERIAL, 'transitions do not commute');
});

test('a declared identity makes an artifact repeatable without merging it', () => {
  const charge = stripeRest.classify({ method: 'POST', path: '/v1/charges', idempotencyKey: 'k-1' });
  assert.equal(charge.class, OP_CLASS.SERIAL, 'still an artifact');
  assert.equal(charge.identity, IDENTITY.DECLARED);
  assert.equal(charge.key, 'idem:k-1');
  assert.equal(charge.retrySafe, true, 'the client named it, so a repeat is the same write');

  const viaHeader = stripeRest.classify({ method: 'POST', path: '/v1/charges', headers: { 'Idempotency-Key': 'k-2' } });
  assert.equal(viaHeader.key, 'idem:k-2', 'the header is read case-insensitively');
});

test('a repeated named write is dropped as a duplicate, and a changed one is not', () => {
  const operations = [
    { id: 'a', method: 'POST', path: '/v1/charges', idempotencyKey: 'k', payload: { amount: 500 } },
    { id: 'b', method: 'POST', path: '/v1/charges', idempotencyKey: 'k', payload: { amount: 500 } },
    { id: 'c', method: 'POST', path: '/v1/charges', idempotencyKey: 'k', payload: { amount: 900 } },
  ];
  const plan = planWrites(operations, { classifier: stripeRest });
  assert.equal(plan.calls.length, 2, 'the identical repeat is dropped, the changed one is not');
  assert.deepEqual(plan.superseded, ['b']);
  assert.deepEqual(plan.calls.map((entry) => entry.from), [['a'], ['c']]);
});

test('explain says what it is, what it merges on, and whether a repeat is safe', () => {
  assert.equal(
    githubRest.explain({ method: 'PATCH', path: '/repos/o/r/issues/7' }),
    'PATCH /repos/o/r/issues/7 -> coalescible (key issue:o/r#7, a repeat is safe): an issue edit is last-write-wins on the fields it sets',
  );
  assert.match(
    githubRest.explain({ method: 'POST', path: '/repos/o/r/issues/7/comments' }),
    /serial \(no key, a repeat is a second write\)/,
  );
});

test('explain names a non-string key without throwing', () => {
  const engine = createClassifier({
    id: 'symbol-key',
    rules: [rule({ key: () => Symbol('thing') })],
  });
  assert.match(
    engine.explain({ method: 'PATCH', path: '/things/7' }),
    /key Symbol\(thing\)/,
  );
});

test('a throttle is a throttle for every provider, and 503 names a wait too', () => {
  assert.equal(backoffFromHeaders({ status: 503, headers: { 'retry-after': '5' } }), 5);
  assert.equal(backoffFromHeaders({ status: 429, headers: { 'Retry-After': '12' } }), 12);
  assert.equal(backoffFromHeaders({ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '500' } }, 400), 100);
  assert.equal(backoffFromHeaders({ status: 404, headers: { 'retry-after': '5' } }), null);
  assert.equal(stripeRest.backoff({ status: 429, headers: { 'retry-after': '3' } }), 3);
});

// A path cannot carry a tab, a newline, a carriage return or a NUL, so a
// pattern that matches one matches nothing. `\/-\rev\/` was meant to be
// `\/-\/rev\/`: the rule compiled, never fired, and the write it named fell to
// the default with no immutable key. A rule that cannot fire is refused here
// rather than discovered by a provider that wondered why its policy was quiet.
test('a rule whose pattern matches a control character is refused', () => {
  const typo = rule({
    methods: ['DELETE'],
    pattern: /^\/a\/-\rev\/([^/]+)$/,
    class: OP_CLASS.SERIAL,
    identity: IDENTITY.DERIVED,
    key: null,
    immutableKey: (m) => `unpublish:${m[1]}`,
  });
  const refuses = (manifest) => assert.throws(() => createClassifier(manifest), (error) => error.code === 'bad_manifest');
  refuses({ id: 'typo', rules: [typo] });
  for (const source of [
    /^\/a\/([^/]+)\t$/,
    /^\/a\/([^/]+)\n$/,
    /^\/a\/([^/]+)\x00$/,
    /^\/a\/([^/]+)\x1b$/,
    /^\/a\/([^/]+)\u0000$/,
    /^\/a\/([^/]+)\u{1b}$/,
    new RegExp('^/a/\u0001/([^/]+)$'),
  ]) {
    refuses({ id: 'typo', rules: [rule({ pattern: source })] });
  }
});

test('a pattern with an escaped backslash is not a control character', () => {
  // `\\r` is a literal backslash and an `r`, which is a path a client can send.
  const classifier = createClassifier({ id: 'backslash', rules: [rule({ pattern: /^\/a\\r\/([^/]+)$/ })] });
  assert.equal(classifier.classify({ method: 'PATCH', path: '/a\\r/7' }).class, OP_CLASS.COALESCIBLE);
});

// RFC 9110 allows `retry-after` to be delta-seconds OR an HTTP-date, and a forge
// that says "come back at 07:28" was answered with null: the reader only knew
// the digits, so the wait fell to whatever the caller's policy was. A date is
// only honoured when it names a month, because Date.parse reads loose strings -
// `2015` is a year, and a reader that guessed at those would invent waits.
test('a retry-after that is an HTTP-date is a wait, and a past one is one second', () => {
  const at = Date.parse('Wed, 21 Oct 2015 07:28:00 GMT') / 1000;
  assert.equal(backoffFromHeaders({ status: 429, headers: { 'retry-after': 'Wed, 21 Oct 2015 07:28:00 GMT' } }, at - 60), 60);
  assert.equal(backoffFromHeaders({ status: 503, headers: { 'Retry-After': 'Sun, 06 Nov 1994 08:49:37 GMT' } }, at), 1);
  assert.equal(backoffFromHeaders({ status: 429, headers: { 'retry-after': 'not a date' } }), null);
  assert.equal(backoffFromHeaders({ status: 429, headers: { 'retry-after': '0' } }), 1, 'delta-seconds still wins');
});


test('an operation and a subject spec are read from their own fields', () => {
  const engine = createClassifier({ id: 'own', rules: [rule()] });
  const inherited = Object.create({ method: 'PATCH', path: '/things/1' });
  assert.equal(engine.classify(inherited).class, OP_CLASS.READ, 'the inherited method and path are not the operation');
  assert.equal(engine.subject(inherited).kind, 'token');
  assert.throws(
    () => createClassifier({ id: 'inherited-subject', rules: [], subject: Object.create({ kind: 'token' }) }),
    (error) => error.code === 'bad_manifest',
  );
});

test('a classifier refuses a non-operation instead of reading it as a GET', () => {
  const engine = createClassifier({ id: 'x', rules: [] });
  for (const operation of [[], 'GET /x', 7]) {
    assert.throws(() => engine.classify(operation), (error) => error.code === 'bad_event', String(operation));
    assert.throws(() => engine.subject(operation), (error) => error.code === 'bad_event', String(operation));
    assert.throws(() => engine.explain(operation), (error) => error.code === 'bad_event', String(operation));
  }
});

test('a throttle reader survives a response or clock it cannot read', () => {
  assert.equal(backoffFromHeaders({ status: Symbol('429'), headers: { 'retry-after': '5' } }), null);
  assert.equal(backoffFromHeaders({ status: 429, headers: { 'retry-after': '5' } }, Symbol('now')), 5);
  assert.equal(backoffFromHeaders({ get status() { throw Symbol('status'); } }), null);
  assert.equal(backoffFromHeaders({ status: 429, get headers() { throw Symbol('headers'); } }), null);
});

test('a classifier manifest or operation whose fields throw is a refusal, not a TypeError', () => {
  assert.throws(
    () => createClassifier(new Proxy({}, { ownKeys() { throw new Error('boom'); } })),
    (error) => error.code === 'bad_manifest',
  );
  const engine = createClassifier({ id: 'operation-once', rules: [] });
  assert.throws(
    () => engine.classify({ get method() { throw new Error('boom'); } }),
    (error) => error.code === 'bad_event',
  );
});

test('a provider callback that throws is bad_event, not a stack', () => {
  const boom = () => { throw new Error('provider boom'); };
  const manifest = (over = {}) => ({ id: 'provider-call', rules: [rule(over)] });
  const refuses = (fn) => assert.throws(fn, (error) => error.code === 'bad_event');

  refuses(() => createClassifier(manifest({ weight: boom })).classify({ method: 'PATCH', path: '/things/7' }));
  refuses(() => createClassifier(manifest({ when: boom })).classify({ method: 'PATCH', path: '/things/7' }));
  refuses(() => createClassifier(manifest({ key: boom })).classify({ method: 'PATCH', path: '/things/7' }));
  refuses(() => createClassifier({
    id: 'declared-boom', declaredKey: boom, reads: ['GET'], rules: [],
  }).classify({ method: 'POST', path: '/things' }));
  refuses(() => createClassifier({
    id: 'immutable-boom',
    rules: [rule({ class: OP_CLASS.SERIAL, immutableKey: boom })],
  }).classify({ method: 'PATCH', path: '/things/7' }));
  refuses(() => createClassifier({
    id: 'subject-boom',
    subject: { kind: 'token', from: boom },
    rules: [],
  }).subject({ method: 'PATCH', path: '/things/7' }));
});

test('a provider rule whose fields throw is bad_manifest, not a stack', () => {
  const hostile = new Proxy({}, { ownKeys() { throw new Error('boom'); } });
  assert.throws(
    () => createClassifier({ id: 'hostile', rules: [hostile] }),
    (error) => error.code === 'bad_manifest',
  );
});
