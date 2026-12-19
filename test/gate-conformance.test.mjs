// The premise, end to end: a brain writes per thought, and the forge sees as
// few calls as its own limits allow. This drives the shipped gate — classify,
// then coalesce or squash, then pace — over a burst shaped like a real run,
// and then over a transport that answers the way GitHub answers when it has
// had enough. Nothing here re-implements the gate; if the plan is wrong, the
// test is wrong in the same way the product is.

import assert from 'node:assert/strict';
import test from 'node:test';

import { planWrites, sendPlan } from '../connectors/github-rest/gate.js';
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
