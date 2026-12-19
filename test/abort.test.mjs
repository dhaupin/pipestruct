import test from 'node:test';
import assert from 'node:assert/strict';

import { IDENTITY, createClassifier } from '../src/classify.mjs';
import { OP_CLASS } from '../src/contract.mjs';
import { planWrites } from '../connectors/github-rest/gate.js';
import { isRefusal } from '../src/refusals.mjs';

const code = (expected) => (error) => isRefusal(error) && error.code === expected;

// A newer answer does not merely win: the older one is still streaming and still
// billed, so it must be cancelled. `abort` is that promise, and it is only
// available where a loser exists - the coalescible class.

const streamer = createClassifier({
  id: 'streamer',
  reads: ['GET'],
  subject: { kind: 'session', why: 'a turn belongs to a conversation' },
  rules: [
    {
      methods: ['POST'],
      pattern: /^\/turns$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.DECLARED,
      abort: true,
      key: (_match, _query, operation) => `turn:${operation.payload.conversation}`,
      why: 'a newer turn supersedes the one still streaming',
    },
    {
      methods: ['POST'],
      pattern: /^\/notes$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.INFERRED,
      key: (m, q, operation) => `note:${operation.payload.id}`,
      why: 'a note is replaced whole',
    },
  ],
});

const turn = (id, text, conversation = 'c1') => ({
  id,
  method: 'POST',
  path: '/turns',
  payload: { conversation, text },
});

test('a superseded turn is named in both lists: superseded, and cancelled', () => {
  const plan = planWrites([turn('t1', 'first'), turn('t2', 'second')], { classifier: streamer });
  assert.equal(plan.calls.length, 1);
  assert.deepEqual(plan.calls[0].payload, { conversation: 'c1', text: 'second' });
  assert.deepEqual(plan.superseded, ['t1']);
  assert.deepEqual(plan.cancellations, ['t1'], 'the caller is told to stop it, not just to ignore it');
});

test('two conversations are two turns, and neither cancels the other', () => {
  const plan = planWrites([turn('t1', 'a', 'c1'), turn('t2', 'b', 'c2')], { classifier: streamer });
  assert.equal(plan.calls.length, 2);
  assert.deepEqual(plan.cancellations, []);
});

test('a coalescible rule without abort names the loser but does not cancel it', () => {
  const plan = planWrites([
    { id: 'n1', method: 'POST', path: '/notes', payload: { id: 'x', body: 'one' } },
    { id: 'n2', method: 'POST', path: '/notes', payload: { id: 'x', body: 'two' } },
  ], { classifier: streamer });
  assert.equal(plan.calls.length, 1);
  assert.deepEqual(plan.superseded, ['n1']);
  assert.deepEqual(plan.cancellations, [], 'a forge edit has nothing in flight to stop');
});

test('abort is refused on any class that has no loser', () => {
  for (const opClass of [OP_CLASS.SERIAL, OP_CLASS.SQUASHABLE]) {
    assert.throws(
      () => createClassifier({
        id: 'bad',
        rules: [{ methods: ['POST'], pattern: /^\/x$/, class: opClass, identity: IDENTITY.INFERRED, key: () => 'k', abort: true, why: 'x' }],
      }),
      code('bad_manifest'),
    );
  }
  assert.throws(
    () => createClassifier({
      id: 'bad',
      rules: [{ methods: ['POST'], pattern: /^\/x$/, class: OP_CLASS.COALESCIBLE, identity: IDENTITY.INFERRED, key: () => 'k', abort: 'yes', why: 'x' }],
    }),
    code('bad_manifest'),
  );
});

test('the classification says so, so a caller can see the promise before the plan', () => {
  const verdict = streamer.classify(turn('t1', 'x'));
  assert.equal(verdict.abort, true);
  assert.equal(streamer.classify({ method: 'POST', path: '/notes', payload: { id: 'x' } }).abort, false);
});

test('the plan still loses nothing: every turn is in a call or in a list', () => {
  const turns = [turn('t1', 'a'), turn('t2', 'b'), turn('t3', 'c')];
  const plan = planWrites(turns, { classifier: streamer });
  const accounted = new Set([...plan.calls.flatMap((call) => call.from), ...plan.superseded, ...plan.cancellations]);
  assert.deepEqual([...accounted].sort(), ['t1', 't2', 't3']);
  assert.equal(plan.calls.length, 1);
});
