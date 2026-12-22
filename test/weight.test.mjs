import test from 'node:test';
import assert from 'node:assert/strict';

import { createClassifier } from '../src/classify.mjs';
import { githubRest } from '../classifiers/github-rest.mjs';
import { openaiAgents } from '../classifiers/openai.mjs';
import { OP_CLASS } from '../src/contract.mjs';
import { planWrites, sendPlan } from '../connectors/github-rest/gate.js';
import { createSubjectBudgets } from '../src/budget.mjs';
import { isRefusal } from '../src/refusals.mjs';

const token = (value) => ({ kind: 'token', value });

// A forge charges a call. An agent API charges tokens or inputs, and a budget
// that counts calls lets one request spend a day's allowance. The weight is the
// call's cost in the subject's own units, and the default is 1 so nothing that
// never mentions it changes.

test('a provider that never mentions weight costs one unit per call', () => {
  assert.equal(githubRest.classify({ method: 'POST', path: '/repos/o/r/issues' }).weight, 1);
  assert.equal(githubRest.classify({ method: 'GET', path: '/repos/o/r' }).weight, 1);
  assert.equal(githubRest.classify({ method: 'POST', path: '/repos/o/r/issues/1/labels' }).weight, 1);
});

test('an embedding call is billed per input, so forty inputs are forty units', () => {
  const inputs = Array.from({ length: 40 }, (_, index) => `chunk ${index}`);
  const verdict = openaiAgents.classify({ method: 'POST', path: '/v1/embeddings', payload: { model: 'small', input: inputs } });
  assert.equal(verdict.class, OP_CLASS.SQUASHABLE);
  assert.equal(verdict.weight, 40);
  assert.equal(openaiAgents.classify({ method: 'POST', path: '/v1/embeddings', payload: ['a'] }).weight, 1);
});

test('a forge merge costs one call, because a forge bills a call', () => {
  const plan = planWrites([
    { id: 'l1', method: 'POST', path: '/repos/o/r/issues/1/labels', payload: ['a'] },
    { id: 'l2', method: 'POST', path: '/repos/o/r/issues/1/labels', payload: ['b'] },
    { id: 'l3', method: 'POST', path: '/repos/o/r/issues/1/labels', payload: ['c'] },
  ], { classifier: githubRest });
  assert.equal(plan.calls.length, 1);
  assert.equal(plan.calls[0].weight, 1, 'three labels are one API call');
});

test('a merge costs the sum of its parts; a coalesced merge costs only the survivor', () => {
  const embeddings = Array.from({ length: 5 }, (_, index) => ({
    id: `e${index}`,
    method: 'POST',
    path: '/v1/embeddings',
    payload: { model: 'small', input: [`chunk ${index}`] },
  }));
  const squashed = planWrites(embeddings, { classifier: openaiAgents });
  assert.equal(squashed.calls.length, 1);
  assert.equal(squashed.calls[0].weight, 5, 'the merged call does all five parts of the work');

  const edits = [
    { id: 'a1', method: 'PATCH', path: '/v1/assistants/asst_1', payload: { name: 'first' } },
    { id: 'a2', method: 'PATCH', path: '/v1/assistants/asst_1', payload: { name: 'second' } },
  ];
  const coalesced = planWrites(edits, { classifier: openaiAgents });
  assert.equal(coalesced.calls.length, 1);
  assert.equal(coalesced.calls[0].weight, 1, 'the superseded edit never happens, so it costs nothing');
});

test('a call too heavy for the remaining budget is deferred, not sent', async () => {
  const operations = Array.from({ length: 4 }, (_, index) => ({
    id: `e${index}`,
    method: 'POST',
    path: '/v1/embeddings',
    payload: { model: 'small', input: [`a`, `b`] },
  }));
  const plan = planWrites(operations, { classifier: openaiAgents });
  assert.equal(plan.calls.length, 1);
  assert.equal(plan.calls[0].weight, 8);

  const budgets = createSubjectBudgets({ limit: 5, windowMs: 60_000 });
  const sent = [];
  const result = await sendPlan(plan, (call) => { sent.push(call.id); return { status: 200 }; }, {
    budgets,
    subject: token('sk-1'),
  });
  assert.equal(sent.length, 0, 'eight units do not fit in five');
  assert.equal(result.deferred.length, 1);
  assert.equal(budgets.peek(token('sk-1')).spent, 0, 'a refused spend is not a partial spend');
});

test('two calls that fit are sent and the third is deferred, in order', async () => {
  const operations = Array.from({ length: 3 }, (_, index) => ({
    id: `c${index}`,
    method: 'POST',
    path: '/v1/chat/completions',
    payload: { prompt: `p${index}` },
  }));
  const plan = planWrites(operations, { classifier: openaiAgents });
  assert.deepEqual(plan.calls.map((call) => call.weight), [1, 1, 1]);

  const budgets = createSubjectBudgets({ limit: 2 });
  const sent = [];
  const result = await sendPlan(plan, (call) => { sent.push(call.id); return { status: 200 }; }, {
    budgets,
    subject: token('sk-1'),
  });
  assert.deepEqual(sent, ['c0', 'c1']);
  assert.equal(result.deferred.length, 1);
  assert.equal(result.deferred[0].id, 'c2');
});

test('a serial rule keeps its weight when the client names the write', () => {
  const classifier = createClassifier({
    id: 'weighted',
    declaredKey: () => 'named-by-client',
    rules: [{ methods: ['POST'], pattern: /^\/x$/, class: OP_CLASS.SERIAL, weight: 5, why: 'five units of work' }],
  });
  const verdict = classifier.classify({ method: 'POST', path: '/x' });
  assert.equal(verdict.class, OP_CLASS.SERIAL);
  assert.equal(verdict.key, 'idem:named-by-client');
  assert.equal(verdict.weight, 5, 'the declared key changes repeat safety, not the price');
  assert.equal(verdict.weighed, true);
});

test('a weight that is not a positive integer is refused at construction or at the call', () => {
  assert.throws(
    () => createClassifier({ id: 'bad', rules: [{ methods: ['POST'], pattern: /^\/x$/, class: OP_CLASS.SERIAL, weight: 0, why: 'x' }] }),
    (error) => isRefusal(error) && error.code === 'bad_manifest',
  );
  assert.throws(
    () => createClassifier({ id: 'bad', rules: [{ methods: ['POST'], pattern: /^\/x$/, class: OP_CLASS.SERIAL, weight: 1.5, why: 'x' }] }),
    (error) => isRefusal(error) && error.code === 'bad_manifest',
  );
  const dynamic = createClassifier({
    id: 'dyn',
    rules: [{ methods: ['POST'], pattern: /^\/x$/, class: OP_CLASS.SERIAL, weight: () => 0, why: 'x' }],
  });
  assert.throws(() => dynamic.classify({ method: 'POST', path: '/x' }), (error) => isRefusal(error) && error.code === 'bad_event');
});
