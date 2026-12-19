import test from 'node:test';
import assert from 'node:assert/strict';

import { openaiAgents } from '../classifiers/openai.mjs';
import { OP_CLASS } from '../src/contract.mjs';
import { planWrites } from '../connectors/github-rest/gate.js';

// An agent API is the case that proves the engine is not about forges: the
// writes are billable artifacts, the appends are message unions, and the most
// common burst is a thousand embedding calls for one document.

test('a thousand embeddings for one model are one call with the union', () => {
  const operations = Array.from({ length: 40 }, (_, index) => ({
    id: `e${index}`,
    method: 'POST',
    path: '/v1/embeddings',
    payload: { model: 'text-embedding-3-small', input: `chunk ${index}` },
  }));
  const plan = planWrites(operations, { classifier: openaiAgents });
  assert.equal(plan.calls.length, 1);
  assert.equal(plan.calls[0].from.length, 40);
  assert.equal(plan.calls[0].key, 'embeddings:text-embedding-3-small');
});

test('a different model is a different key, because it is a different vector space', () => {
  const plan = planWrites([
    { id: 'a', method: 'POST', path: '/v1/embeddings', payload: { model: 'small', input: 'x' } },
    { id: 'b', method: 'POST', path: '/v1/embeddings', payload: { model: 'large', input: 'y' } },
  ], { classifier: openaiAgents });
  assert.equal(plan.calls.length, 2);
  assert.deepEqual(plan.calls.map((call) => call.key).sort(), ['embeddings:large', 'embeddings:small']);
});

test('thread appends squash into one call; a completion never merges', () => {
  const operations = [
    { id: 'm1', method: 'POST', path: '/v1/threads/t1/messages', payload: ['one'] },
    { id: 'm2', method: 'POST', path: '/v1/threads/t1/messages', payload: ['two'] },
    { id: 'c1', method: 'POST', path: '/v1/chat/completions', payload: { prompt: 'a' } },
    { id: 'c2', method: 'POST', path: '/v1/chat/completions', payload: { prompt: 'b' } },
    { id: 'r1', method: 'POST', path: '/v1/threads/t1/runs', payload: {} },
  ];
  const plan = planWrites(operations, { classifier: openaiAgents });
  const appended = plan.calls.find((call) => call.key === 'messages:t1');
  assert.deepEqual(appended.from.sort(), ['m1', 'm2']);
  assert.deepEqual(appended.payload, ['one', 'two'], 'the union is the payload');

  const completions = plan.calls.filter((call) => call.op.path === '/v1/chat/completions');
  assert.equal(completions.length, 2, 'two completions are two charges, never one call');
  assert.equal(plan.calls.filter((call) => call.op.path.endsWith('/runs')).length, 1);
  assert.equal(plan.superseded.length, 0);
});

test('an assistant edit coalesces: the last settings win and the earlier one is named', () => {
  const plan = planWrites([
    { id: 'a1', method: 'PATCH', path: '/v1/assistants/asst_1', payload: { name: 'first' } },
    { id: 'a2', method: 'PATCH', path: '/v1/assistants/asst_1', payload: { name: 'second' } },
  ], { classifier: openaiAgents });
  assert.equal(plan.calls.length, 1);
  assert.deepEqual(plan.calls[0].payload, { name: 'second' });
  assert.deepEqual(plan.superseded, ['a1'], 'the superseded edit is named, not dropped');
});

test('a delete is repeat-safe, so a retry is the same write rather than a second one', () => {
  const verdict = openaiAgents.classify({ method: 'DELETE', path: '/v1/threads/t1' });
  assert.equal(verdict.class, OP_CLASS.COALESCIBLE);
  assert.equal(verdict.retrySafe, true);
  const completion = openaiAgents.classify({ method: 'POST', path: '/v1/chat/completions' });
  assert.equal(completion.class, OP_CLASS.SERIAL);
  assert.equal(completion.retrySafe, false, 'a completion is never safe to repeat');
});

test('an unrecognised agent write is serial, the same default as everywhere else', () => {
  const verdict = openaiAgents.classify({ method: 'POST', path: '/v1/something/new' });
  assert.equal(verdict.class, OP_CLASS.SERIAL);
  assert.match(verdict.why, /unrecognised/);
});

test('the subject is the credential, and the caller supplies it', () => {
  const subject = openaiAgents.subject({ method: 'POST', path: '/v1/embeddings' });
  assert.equal(subject.kind, 'token');
  assert.equal(subject.value, null, 'the engine never derives a key');
});
