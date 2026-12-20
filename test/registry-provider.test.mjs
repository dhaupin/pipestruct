import test from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../classifiers/registry.mjs';
import { planWrites, sendPlan } from '../connectors/github-rest/gate.js';
import { createSubjectBudgets } from '../src/budget.mjs';
import { OP_CLASS } from '../src/contract.mjs';

const code = (expected) => (error) => error?.code === expected;

const npmPublish = (id, version) => ({ id, method: 'PUT', path: '/left-pad', payload: { version } });
const dockerManifest = (id, reference) => ({ id, method: 'PUT', path: `/v2/creadev/pipestruct/manifests/${reference}`, payload: {} });
const digest = `sha256:${'a'.repeat(64)}`;

test('the fourth provider is a registry: four services, one classifier', () => {
  assert.equal(registry.classify(npmPublish('a', '1.0.0')).class, OP_CLASS.SERIAL);
  assert.equal(registry.classify({ id: 'b', method: 'PUT', path: '/-/package/left-pad/dist-tags/latest' }).class, OP_CLASS.COALESCIBLE);
  assert.equal(registry.classify({ id: 'c', method: 'POST', path: '/legacy/' }).class, OP_CLASS.SERIAL);
  assert.equal(registry.classify({ id: 'd', method: 'PUT', path: '/api/v1/crates/new' }).class, OP_CLASS.SERIAL);
  assert.equal(registry.classify(dockerManifest('e', 'latest')).class, OP_CLASS.COALESCIBLE, 'a tag is a pointer');
  assert.equal(registry.classify(dockerManifest('f', digest)).class, OP_CLASS.SERIAL, 'a digest is a fact');
  assert.equal(registry.classify({ id: 'g', method: 'GET', path: '/v2/creadev/pipestruct/manifests/latest' }).class, OP_CLASS.READ);
});

test('a version is immutable, so the plan refuses it twice and names both', () => {
  assert.throws(
    () => planWrites([npmPublish('first', '1.0.0'), npmPublish('second', '1.0.0')], { classifier: registry }),
    (error) => code('bad_event')(error) && /first/.test(error.detail) && /second/.test(error.detail) && /npm:left-pad@1\.0\.0/.test(error.detail),
  );
  const plan = planWrites([npmPublish('one', '1.0.0'), npmPublish('two', '1.0.1')], { classifier: registry });
  assert.equal(plan.calls.length, 2, 'two versions are two publishes');
});

test('a container digest is immutable too, and a tag is not', () => {
  assert.throws(
    () => planWrites([dockerManifest('d1', digest), dockerManifest('d2', digest)], { classifier: registry }),
    code('bad_event'),
  );
  const plan = planWrites([dockerManifest('t1', 'latest'), dockerManifest('t2', 'latest')], { classifier: registry });
  assert.equal(plan.calls.length, 1, 'one tag, one push');
  assert.deepEqual(plan.calls[0].from, ['t1', 't2'], 'both ids stay accounted for');
  assert.equal(plan.superseded.length, 1);
});

test('yank and unyank are one flag, so they coalesce', () => {
  const plan = planWrites([
    { id: 'y1', method: 'PUT', path: '/api/v1/crates/pipestruct/0.4.0/yank' },
    { id: 'y2', method: 'DELETE', path: '/api/v1/crates/pipestruct/0.4.0/yank' },
  ], { classifier: registry });
  assert.equal(plan.calls.length, 1);
  assert.deepEqual(plan.superseded, ['y1']);
});

test('one release spends from three rows, because three services count three things', () => {
  const plan = planWrites([
    npmPublish('npm', '0.4.0'),
    { id: 'pypi', method: 'POST', path: '/legacy/', payload: { name: 'pipestruct', version: '0.4.0' } },
    dockerManifest('docker', '0.4.0'),
  ], { classifier: registry });
  assert.deepEqual(plan.calls.map((entry) => entry.subject.kind), ['token', 'account', 'address']);
  assert.equal(registry.subject(npmPublish('x', '1.0.0')).kind, 'token');
  assert.equal(registry.subject({ method: 'POST', path: '/legacy/' }).kind, 'account');
  assert.equal(registry.subject({ method: 'PUT', path: '/api/v1/crates/new' }).kind, 'account');
  assert.equal(registry.subject(dockerManifest('x', 'latest')).kind, 'address');
});

test('sendPlan spends each call from its own row, and refuses one value for two rows', async () => {
  const operations = [
    npmPublish('npm', '0.4.0'),
    { id: 'pypi', method: 'POST', path: '/legacy/', payload: { name: 'pipestruct', version: '0.4.0' } },
    dockerManifest('docker', '0.4.0'),
  ];
  const budgets = createSubjectBudgets({ limit: 1, windowMs: 60_000, maxSubjects: 4 });
  const subjects = { token: 'npm_token', account: 'pypi_user', address: '203.0.113.7' };

  const first = await sendPlan(planWrites(operations, { classifier: registry }), () => ({ status: 200 }), { budgets, subjects });
  assert.equal(first.sent.length, 3);
  assert.equal(budgets.peek({ kind: 'token', value: 'npm_token' }).spent, 1);
  assert.equal(budgets.peek({ kind: 'account', value: 'pypi_user' }).spent, 1);
  assert.equal(budgets.peek({ kind: 'address', value: '203.0.113.7' }).spent, 1);

  const second = await sendPlan(planWrites(operations, { classifier: registry }), () => ({ status: 200 }), { budgets, subjects });
  assert.equal(second.sent.length, 0, 'every row is full');
  assert.equal(second.deferred.length, 3);

  await assert.rejects(
    () => sendPlan(planWrites(operations, { classifier: registry }), () => ({ status: 200 }), {
      budgets,
      subject: { kind: 'token', value: 'npm_token' },
    }),
    (error) => code('bad_event')(error) && /spends per account/.test(error.detail),
  );
});

test('a subjects function sees the call, so a per-repo row is possible', async () => {
  const budgets = createSubjectBudgets({ limit: 5, windowMs: 60_000, maxSubjects: 4 });
  const plan = planWrites([dockerManifest('one', 'latest'), dockerManifest('two', 'edge')], { classifier: registry });
  const seen = [];
  const result = await sendPlan(plan, () => ({ status: 200 }), {
    budgets,
    subjects: (call) => { seen.push(call.op.path); return '203.0.113.7'; },
  });
  assert.equal(result.sent.length, 2);
  assert.equal(seen.length, 2);
  assert.equal(budgets.peek({ kind: 'address', value: '203.0.113.7' }).spent, 2);
});

// The unpublish rule was written `/^\/([^/]+)\/-\rev\/([^/]+)$/`, and `\r` in a
// regex is a carriage return, so the pattern named a path that cannot exist and
// the rule never fired: an unpublish fell to "unrecognised write", lost its
// immutable key, and a second unpublish of the same revision was allowed.
test('an unpublish names one revision, and the plan refuses it twice', () => {
  const unpublish = (id, version) => ({ id, method: 'DELETE', path: `/left-pad/-/rev/${version}` });
  const first = registry.classify(unpublish('u1', '1.0.0'));
  assert.equal(first.class, OP_CLASS.SERIAL);
  assert.equal(first.immutableKey, 'npm-unpublish:left-pad@1.0.0');
  assert.equal(first.why, 'an unpublish names one revision, and a second attempt names nothing');
  assert.throws(
    () => planWrites([unpublish('u1', '1.0.0'), unpublish('u2', '1.0.0')], { classifier: registry }),
    code('bad_event'),
  );
  assert.equal(planWrites([unpublish('u3', '1.0.0'), unpublish('u4', '1.0.1')], { classifier: registry }).calls.length, 2);
});
