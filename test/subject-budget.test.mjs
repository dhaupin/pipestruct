import test from 'node:test';
import assert from 'node:assert/strict';

import { createClassifier } from '../src/classify.mjs';
import { SUBJECT, SUBJECTS, subjectKey, createSubjectBudgets } from '../src/budget.mjs';
import { githubRest } from '../classifiers/github-rest.mjs';
import { stripeRest } from '../classifiers/stripe.mjs';
import { planWrites, sendPlan, sendReads } from '../connectors/github-rest/gate.js';
import { OP_CLASS } from '../src/contract.mjs';
import { isRefusal } from '../src/refusals.mjs';

const token = (value) => ({ kind: SUBJECT.TOKEN, value });

test('the subject vocabulary is closed, because a kind nobody counts per is not a budget', () => {
  assert.deepEqual([...SUBJECTS].sort(), ['account', 'address', 'channel', 'session', 'token']);
  assert.throws(() => subjectKey({ kind: 'vibe', value: 'x' }), (error) => isRefusal(error) && error.code === 'bad_event');
  assert.throws(() => subjectKey({ kind: 'token', value: '' }), (error) => isRefusal(error));
});

test('a subject without a value is the caller\'s to supply, and a key only exists once it is', () => {
  assert.equal(subjectKey({ kind: 'token', value: null }), null);
  assert.equal(subjectKey({ kind: 'token', value: 'ghp_1' }), 'token:ghp_1');
  assert.equal(subjectKey({ kind: 'channel', value: 'C123' }), 'channel:C123');
  assert.throws(() => subjectKey(Object.create({ kind: 'token', value: 'ghp_1' })), (error) => isRefusal(error) && error.code === 'bad_event');
});

test('GitHub counts per token and Stripe per account; a provider that names neither gets the credential default', () => {
  assert.equal(githubRest.subject({ method: 'POST', path: '/repos/o/r/issues' }).kind, 'token');
  assert.equal(stripeRest.subject({ method: 'POST', path: '/v1/charges' }).kind, 'account');

  const unnamed = createClassifier({ id: 'anonymous', rules: [] });
  const subject = unnamed.subject({ method: 'POST', path: '/x' });
  assert.equal(subject.kind, 'token');
  assert.equal(subject.value, null);
  assert.match(subject.why, /credential/);
});

test('a provider may read the value off the route, and a junk value is refused rather than used', () => {
  const slackish = createClassifier({
    id: 'slackish',
    rules: [],
    subject: {
      kind: 'channel',
      from: (operation) => operation?.path?.match(/^\/channels\/([A-Z0-9]+)/)?.[1] ?? null,
    },
  });
  assert.deepEqual(
    { ...slackish.subject({ method: 'POST', path: '/channels/C42/messages' }) },
    { kind: 'channel', value: 'C42', why: 'counted per channel' },
  );
  assert.equal(slackish.subject({ method: 'POST', path: '/users' }).value, null);

  const broken = createClassifier({
    id: 'broken',
    rules: [],
    subject: { kind: 'channel', from: () => 42 },
  });
  assert.throws(() => broken.subject({ method: 'POST', path: '/x' }), (error) => isRefusal(error) && error.code === 'bad_event');
});

test('a manifest that counts per something unknown is refused at construction', () => {
  assert.throws(
    () => createClassifier({ id: 'odd', rules: [], subject: { kind: 'user' } }),
    (error) => isRefusal(error) && error.code === 'bad_manifest',
  );
  assert.throws(
    () => createClassifier({ id: 'odd', rules: [], subject: { kind: 'token', from: 'nope' } }),
    (error) => isRefusal(error) && error.code === 'bad_manifest',
  );
});

test('one budget per subject: a loud token cannot spend a quiet one\'s limit', () => {
  const budgets = createSubjectBudgets({ limit: 2 });
  assert.equal(budgets.spend(token('ghp_loud')), true);
  assert.equal(budgets.spend(token('ghp_loud')), true);
  assert.equal(budgets.spend(token('ghp_loud')), false);
  assert.equal(budgets.spend(token('ghp_quiet')), true, 'a second subject has its own row');
  assert.deepEqual({ ...budgets.peek(token('ghp_quiet')) }, { key: 'token:ghp_quiet', spent: 1, remaining: 1, exhausted: false });
  assert.equal(budgets.peek(token('ghp_loud')).exhausted, true);
  assert.equal(budgets.size, 2);
});

test('a call the forge answered is recorded even past the cap', () => {
  const budgets = createSubjectBudgets({ limit: 1 });
  assert.equal(budgets.spend(token('ghp_1')), true);
  assert.equal(budgets.record(token('ghp_1')), 2);
  assert.deepEqual(
    { ...budgets.peek(token('ghp_1')) },
    { key: 'token:ghp_1', spent: 2, remaining: -1, exhausted: true },
  );
  assert.throws(() => budgets.record(token('ghp_1'), 0), (error) => isRefusal(error) && error.code === 'bad_spend');
});

test('spending without a value is refused: a budget with no owner is a number, not a limit', () => {
  const budgets = createSubjectBudgets({ limit: 5 });
  assert.throws(() => budgets.spend({ kind: 'token', value: null }), (error) => isRefusal(error) && error.code === 'bad_event');
});

test('a plan operation is copied once, so a getter cannot classify one write and record another', () => {
  let idReads = 0;
  let methodReads = 0;
  const operation = {
    get id() {
      idReads += 1;
      return idReads === 1 ? 'a' : 'b';
    },
    get method() {
      methodReads += 1;
      return methodReads === 1 ? 'POST' : 'DELETE';
    },
    path: '/repos/o/r/issues',
  };
  const plan = planWrites([operation]);
  assert.equal(plan.calls[0].from[0], 'a');
  assert.equal(plan.calls[0].op.method, 'POST');
  assert.equal(idReads, 1, 'the id was read once');
  assert.equal(methodReads, 1, 'the method was read once');
});

test('a plan operation or classifier answer that cannot be read is bad_event', () => {
  const hostile = { method: 'POST', path: '/x' };
  Object.defineProperty(hostile, 'id', { get() { throw new Error('no id'); } });
  assert.throws(
    () => planWrites([hostile]),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );

  const classifier = {
    classify: () => ({ get class() { throw new Error('no class'); } }),
  };
  assert.throws(
    () => planWrites([{ id: 'a', method: 'POST', path: '/x' }], { classifier }),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );
});

test('a per-call subject is copied once, so one plan cannot spend from two rows', () => {
  let kindReads = 0;
  const subject = {
    get kind() {
      kindReads += 1;
      return kindReads === 1 ? SUBJECT.TOKEN : SUBJECT.ACCOUNT;
    },
    value: 'v',
  };
  const classifier = {
    classify: () => ({ class: OP_CLASS.SERIAL, key: null, why: 'serial', subject }),
  };
  const plan = planWrites([
    { id: 'a', method: 'POST', path: '/x' },
    { id: 'b', method: 'POST', path: '/y' },
  ], { classifier });
  assert.equal(kindReads, 1, 'the subject was copied once');
  assert.equal(plan.calls[0].subject.kind, SUBJECT.TOKEN);
  assert.equal(plan.calls[1].subject.kind, SUBJECT.TOKEN);
  assert.equal(Object.isFrozen(plan.calls[0].subject), true);
});

test('a sendPlan call freezes a custom payload, while the caller keeps its object', async () => {
  const payload = { nested: { value: 1 } };
  await sendPlan({ calls: [{ id: 'c', op: { method: 'POST', path: '/x' }, payload }] }, (call) => {
    assert.equal(Object.isFrozen(call.payload), true);
    assert.equal(Object.isFrozen(call.payload.nested), true);
    assert.throws(() => { call.payload.nested.value = 2; }, TypeError);
    return { status: 201 };
  }, {});
  assert.equal(payload.nested.value, 1, 'the caller payload was not frozen or changed');
});

test('a non-JSON response body is copied as a value, not flattened into an empty record', async () => {
  const when = new Date('2020-01-01T00:00:00.000Z');
  const bytes = Buffer.from('hello');
  const table = new Map([['k', 'v']]);
  const result = await sendPlan(
    { calls: [{ id: 'c', op: { method: 'POST', path: '/x' } }] },
    () => ({ status: 201, headers: {}, body: { when, bytes, table } }),
    {},
  );
  const body = result.sent[0].response.body;
  assert.ok(body.when instanceof Date, 'a Date stayed a Date');
  assert.equal(body.when.toISOString(), '2020-01-01T00:00:00.000Z');
  assert.equal(Buffer.from(body.bytes).toString(), 'hello', 'a Buffer kept its bytes');
  assert.equal(body.table.get('k'), 'v', 'a Map kept its entries');
});

test('a transport response is copied once, so backoff and the receipt read the same headers', async () => {
  let headerReads = 0;
  const response = {
    status: 201,
    get headers() {
      headerReads += 1;
      return headerReads === 1 ? {} : { 'retry-after': '5' };
    },
  };
  const result = await sendPlan({ calls: [{ id: 'c', op: { method: 'POST', path: '/x' } }] }, () => response, {});
  assert.equal(result.sent.length, 1, 'the first read saw no throttle');
  assert.equal(headerReads, 1, 'the headers were read once');
  assert.equal(result.sent[0].response.headers['retry-after'], undefined);
});

test('a plan payload is a frozen JSON copy, so a classifier or transport cannot rewrite it', async () => {
  const payload = { nested: { value: 1 } };
  let classifierSawFrozen = false;
  const classifier = {
    classify: (operation) => {
      classifierSawFrozen = Object.isFrozen(operation.payload) && Object.isFrozen(operation.payload.nested);
      return githubRest.classify(operation);
    },
  };
  const plan = planWrites(
    [{ id: 'a', method: 'POST', path: '/repos/o/r/issues', payload }],
    { classifier },
  );
  assert.equal(classifierSawFrozen, true, 'the classifier sees the frozen copy');
  assert.notEqual(plan.calls[0].payload, payload, 'the caller object is not the plan payload');
  assert.equal(Object.isFrozen(plan.calls[0].payload), true);
  assert.equal(Object.isFrozen(plan.calls[0].payload.nested), true);

  const result = await sendPlan(plan, (call) => {
    assert.throws(() => { call.payload.nested.value = 2; }, TypeError);
    return { status: 201 };
  }, {});
  assert.equal(result.sent[0].payload.nested.value, 1);
  assert.equal(payload.nested.value, 1, 'the caller payload was not frozen or changed');
});

test('a plan payload is the JSON the wire carries, not the object with toJSON', () => {
  const plan = planWrites([{
    id: 'a',
    method: 'POST',
    path: '/repos/o/r/issues',
    payload: { toJSON: () => ({ wire: true }) },
  }]);
  assert.deepEqual(plan.calls[0].payload, { wire: true });
  assert.equal(JSON.stringify(plan.calls[0].payload), '{"wire":true}');
});

test('a sendPlan transport sees one frozen op and headers', async () => {
  const call = { id: 'c', op: { method: 'POST', path: '/x' }, headers: { 'x-test': 'yes' } };
  let frozenOp = false;
  let frozenHeaders = false;
  await sendPlan({ calls: [call] }, (request) => {
    frozenOp = Object.isFrozen(request.op);
    frozenHeaders = Object.isFrozen(request.headers);
    return { status: 201 };
  }, {});
  assert.equal(frozenOp, true, 'the op is frozen');
  assert.equal(frozenHeaders, true, 'the headers are frozen');

  await assert.rejects(
    sendPlan({ calls: [{ id: 'c', op: { get method() { throw new Error('no method'); } } }] }, () => ({ status: 201 }), {}),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );
});

test('a call is copied once, so a weight getter cannot spend one price and report another', async () => {
  let weightReads = 0;
  const call = {
    id: 'c',
    op: { method: 'POST', path: '/x' },
    get weight() {
      weightReads += 1;
      return weightReads === 1 ? 1 : 99;
    },
  };
  const result = await sendPlan({ calls: [call] }, () => ({ status: 201 }), {
    budgets: createSubjectBudgets({ limit: 5 }),
    subject: token('ghp_1'),
  });
  assert.equal(result.sent[0].weight, 1);
  assert.equal(weightReads, 1, 'the weight was read once');
});

test('a call id is read once when a throttle defers it', async () => {
  let idReads = 0;
  const call = {
    op: { method: 'POST', path: '/x' },
    get id() {
      idReads += 1;
      return idReads === 1 ? 'c' : 'changed';
    },
  };
  const result = await sendPlan(
    { calls: [call] },
    () => ({ status: 429, headers: { 'retry-after': '5' } }),
    {},
  );
  assert.equal(result.deferred[0].id, 'c');
  assert.equal(idReads, 1, 'the id was read once');
});

test('a call needs an id, and one whose fields cannot be read is bad_event', async () => {
  await assert.rejects(
    sendPlan({ calls: [{ op: { method: 'POST', path: '/x' } }] }, () => ({ status: 201 }), {}),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );

  const hostile = { id: 'c', op: { method: 'POST', path: '/x' }, get weight() { throw new Error('no weight'); } };
  await assert.rejects(
    sendPlan({ calls: [hostile] }, () => ({ status: 201 }), {
      budgets: createSubjectBudgets({ limit: 5 }),
      subject: token('ghp_1'),
    }),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );
});

test('a single subject is read once, so a getter cannot spend one plan from two rows', async () => {
  let kindReads = 0;
  let valueReads = 0;
  const flip = {
    get kind() {
      kindReads += 1;
      return kindReads === 1 ? SUBJECT.TOKEN : SUBJECT.ACCOUNT;
    },
    get value() {
      valueReads += 1;
      return valueReads === 1 ? 'ghp_1' : 'ghp_2';
    },
  };
  const plan = planWrites([
    { id: 'a', method: 'POST', path: '/repos/o/r/issues/1/comments', payload: 'a' },
    { id: 'b', method: 'POST', path: '/repos/o/r/issues/1/comments', payload: 'b' },
  ]);
  const result = await sendPlan(plan, () => ({ status: 201 }), {
    budgets: createSubjectBudgets({ limit: 5 }),
    subject: flip,
  });
  assert.equal(result.sent.length, 2);
  assert.equal(kindReads, 1, 'the kind was read once');
  assert.equal(valueReads, 1, 'the value was read once');
});

test('a subject whose fields cannot be read is bad_event, not a raw error', async () => {
  const budgets = createSubjectBudgets({ limit: 5 });
  const plan = planWrites([{ id: 'a', method: 'POST', path: '/repos/o/r/issues/1/comments', payload: 'a' }]);
  const hostile = { value: 'ghp_1' };
  Object.defineProperty(hostile, 'kind', { get() { throw new Error('no kind'); } });
  await assert.rejects(
    sendPlan(plan, () => ({ status: 201 }), { budgets, subject: hostile }),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );

  const entrySubject = { id: 'a', subject: hostile };
  await assert.rejects(
    sendPlan({ calls: [entrySubject] }, () => ({ status: 201 }), { budgets, subject: token('ghp_1') }),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );
});

test('a subject without a kind is refused, because a value with no row is not a subject', async () => {
  await assert.rejects(
    sendPlan(planWrites([{ id: 'a', method: 'POST', path: '/repos/o/r/issues/1/comments', payload: 'a' }]), () => ({ status: 201 }), {
      budgets: createSubjectBudgets({ limit: 5 }),
      subject: { value: 'ghp_1' },
    }),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );
});

test('the subject table is capped, and the cap refuses instead of forgetting', () => {
  const budgets = createSubjectBudgets({ limit: 1, maxSubjects: 2 });
  assert.equal(budgets.spend(token('a')), true);
  assert.equal(budgets.spend(token('b')), true);
  assert.throws(() => budgets.spend(token('c')), (error) => isRefusal(error) && error.code === 'budget_exhausted');
  assert.equal(budgets.size, 2, 'the refusal did not evict a row');
  budgets.reset(token('a'));
  assert.equal(budgets.spend(token('c')), true, 'a reset window makes room');
});

test('a custom budget is checked for every method the gates call', async () => {
  const writes = planWrites([{ id: 'w', method: 'POST', path: '/repos/o/r/check-runs', payload: {} }]);
  const reads = planWrites([{ id: 'r', method: 'GET', path: '/repos/o/r/issues/7' }]);
  for (const budgets of [
    { spend: () => true, windowMs: 1000 },
    { peek: () => ({ exhausted: false }), spend: () => true },
    { peek: () => ({ exhausted: false }), spend: () => true, windowMs: 1000, record: 5 },
  ]) {
    await assert.rejects(
      sendPlan(writes, () => ({ status: 201 }), { budgets, subject: token('t') }),
      (error) => isRefusal(error) && error.code === 'bad_event',
      'sendPlan refuses a budget missing a method or carrying a bad record',
    );
    await assert.rejects(
      sendReads(reads, () => ({ status: 200 }), { budgets, subject: token('t') }),
      (error) => isRefusal(error) && error.code === 'bad_event',
      'sendReads refuses the same shape',
    );
  }
});

test('a budget whose field cannot be read is bad_event, not a ReferenceError', async () => {
  const hostile = { spend: () => true, windowMs: 1000 };
  Object.defineProperty(hostile, 'peek', { get() { throw new Error('no peek'); } });
  await assert.rejects(
    sendPlan(planWrites([{ id: 'w', method: 'POST', path: '/repos/o/r/check-runs', payload: {} }]), () => ({ status: 201 }), {
      budgets: hostile,
      subject: token('ghp_1'),
    }),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );
});

test('a budget is read once, so a getter cannot change the method after the gate', async () => {
  let reads = 0;
  const flip = {
    spend: () => true,
    windowMs: 1000,
    get peek() {
      reads += 1;
      return reads === 1 ? () => ({ exhausted: true }) : 5;
    },
  };
  const result = await sendReads(
    planWrites([{ id: 'r', method: 'GET', path: '/repos/o/r/issues/7' }]),
    () => ({ status: 200 }),
    { budgets: flip, subject: token('ghp_1') },
  );
  assert.equal(result.deferred[0].reason, 'budget');
  assert.equal(reads, 1, 'the budget was read once');
});

test('a full budget defers the call rather than dropping it', async () => {
  const operations = Array.from({ length: 4 }, (_, index) => ({
    id: `op-${index}`,
    method: 'POST',
    path: '/repos/o/r/check-runs',
    payload: { name: `job ${index}` },
  }));
  const plan = planWrites(operations);
  assert.equal(plan.calls.length, 4);

  const budgets = createSubjectBudgets({ limit: 2, windowMs: 60_000 });
  const sent = [];
  const result = await sendPlan(plan, (call) => { sent.push(call.id); return { status: 201 }; }, {
    at: 0,
    budgets,
    subject: token('ghp_1'),
  });

  assert.equal(sent.length, 2);
  assert.equal(result.deferred.length, 2);
  assert.equal(result.sent.length + result.deferred.length, plan.calls.length, 'no call vanished');
  for (const event of result.deferred) {
    assert.equal(event.reason, 'budget');
    assert.equal(event.retryAfterSeconds, 60);
    assert.ok(event.expiresAt - event.deferredAt >= 60_000, 'the deferral outlives the window it waits for');
  }
  assert.equal(budgets.peek(token('ghp_1')).spent, 2);
});

test('a budget with no subject is refused before anything is sent', async () => {
  const plan = planWrites([{ id: 'a', method: 'POST', path: '/repos/o/r/check-runs' }]);
  await assert.rejects(
    sendPlan(plan, () => ({ status: 201 }), { budgets: createSubjectBudgets({ limit: 1 }) }),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );
});

test('two tokens through the same plan each spend from their own row', async () => {
  const plan = planWrites(Array.from({ length: 4 }, (_, index) => ({
    id: `op-${index}`,
    method: 'POST',
    path: '/repos/o/r/check-runs',
    payload: { name: `job ${index}` },
  })));
  const budgets = createSubjectBudgets({ limit: 2 });
  const first = await sendPlan(plan, () => ({ status: 201 }), { budgets, subject: token('ghp_a') });
  const second = await sendPlan(plan, () => ({ status: 201 }), { budgets, subject: token('ghp_b') });
  assert.equal(first.sent.length, 2);
  assert.equal(second.sent.length, 2, 'a different token has its own limit');
  assert.equal(budgets.size, 2);
});

test('a subject value is read from its own fields, and a non-printable spend is refused', () => {
  const budgets = createSubjectBudgets({ limit: 5 });
  const subject = Object.assign(Object.create({ kind: 'account' }), { kind: 'token', value: 'ghp_a' });
  assert.equal(budgets.spend(subject), true);
  assert.equal(budgets.peek({ kind: 'token', value: 'ghp_a' }).spent, 1);
  assert.throws(() => budgets.spend({ kind: 'token', value: 'ghp_a' }, 1n), (error) => isRefusal(error) && error.code === 'bad_spend');
  assert.throws(() => budgets.spend({ kind: 'token', value: 'ghp_a' }, Symbol('spend')), (error) => isRefusal(error) && error.code === 'bad_spend');
});

test('a reset with no subject value is refused instead of clearing every row', () => {
  const budgets = createSubjectBudgets({ limit: 5 });
  assert.equal(budgets.spend(token('a')), true);
  assert.throws(
    () => budgets.reset({ kind: SUBJECT.TOKEN, value: null }),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );
  assert.equal(budgets.peek(token('a')).spent, 1, 'the other row still holds its spend');
});

test('a whole-table reset is explicit, so a window boundary is not a missing subject', () => {
  const budgets = createSubjectBudgets({ limit: 5 });
  budgets.spend(token('a'));
  budgets.spend(token('b'));
  assert.equal(budgets.resetAll(), true);
  assert.equal(budgets.peek(token('a')).spent, 0);
  assert.equal(budgets.peek(token('b')).spent, 0);
});

test('a subject whose fields throw is bad_event at both budget doors', () => {
  const hostile = new Proxy({ kind: 'token', value: 'ghp_1' }, {
    ownKeys() { throw new Error('boom'); },
  });
  assert.throws(() => subjectKey(hostile), (error) => isRefusal(error) && error.code === 'bad_event');
  assert.throws(
    () => createSubjectBudgets({ limit: 1 }).spend(hostile, 1),
    (error) => isRefusal(error) && error.code === 'bad_event',
  );
});
