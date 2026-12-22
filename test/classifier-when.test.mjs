import test from 'node:test';
import assert from 'node:assert/strict';

import { IDENTITY, createClassifier } from '../src/classify.mjs';
import { OP_CLASS } from '../src/contract.mjs';
import { planWrites } from '../connectors/github-rest/gate.js';

const code = (expected) => (error) => error?.code === expected;

// A rule's method and pattern say "this route"; `when` says "this operation".
// A chat completion is one turn only when the caller names the conversation, so
// the predicate is what lets one route carry two classes without guessing.

const whenful = () => createClassifier({
  id: 'whenful',
  subject: { kind: 'token', why: 'a test subject' },
  rules: [
    {
      methods: ['POST'],
      pattern: /^\/turns$/,
      class: OP_CLASS.COALESCIBLE,
      identity: IDENTITY.DECLARED,
      abort: true,
      when: (_match, _query, operation) => operation?.payload?.conversation === 'c1',
      key: (_match, _query, operation) => `turn:${operation.payload.conversation}`,
      why: 'a named turn',
    },
    {
      methods: ['POST'],
      pattern: /^\/turns$/,
      class: OP_CLASS.SERIAL,
      why: 'an unnamed turn is a fresh artifact',
    },
  ],
});

test('a when predicate decides whether a rule applies, and false falls through', () => {
  const classifier = whenful();
  assert.equal(classifier.classify({ method: 'POST', path: '/turns', payload: { conversation: 'c1' } }).class, OP_CLASS.COALESCIBLE);
  const unnamed = classifier.classify({ method: 'POST', path: '/turns', payload: { text: 'x' } });
  assert.equal(unnamed.class, OP_CLASS.SERIAL);
  assert.match(unnamed.why, /unnamed/);
});

test('the subject comes from the rule that classified, when included', () => {
  const classifier = createClassifier({
    id: 'subjectful',
    rules: [
      {
        methods: ['POST'],
        pattern: /^\/chat$/,
        class: OP_CLASS.SERIAL,
        when: (_match, query) => query.turn === '1',
        subject: { kind: 'channel', why: 'one conversation counts per channel' },
        why: 'a named turn',
      },
      {
        methods: ['POST'],
        pattern: /^\/chat$/,
        class: OP_CLASS.SERIAL,
        subject: { kind: 'account', why: 'an unnamed completion counts per account' },
        why: 'a fresh completion',
      },
    ],
  });
  assert.equal(classifier.classify({ method: 'POST', path: '/chat' }).why, 'a fresh completion');
  assert.equal(classifier.subject({ method: 'POST', path: '/chat' }).kind, 'account');
  assert.equal(classifier.subject({ method: 'POST', path: '/chat?turn=1' }).kind, 'channel');
});

test('the predicate sees the match, the query and the operation', () => {
  let seen;
  const classifier = createClassifier({
    id: 'seer',
    rules: [{
      methods: ['POST'],
      pattern: /^\/items\/([^/]+)$/,
      class: OP_CLASS.SERIAL,
      when: (match, query, operation) => {
        seen = { match: match[1], query, id: operation.id };
        return true;
      },
      why: 'probe',
    }],
  });
  classifier.classify({ id: 'i1', method: 'POST', path: '/items/7?x=1' });
  assert.deepEqual(seen, { match: '7', query: { x: '1' }, id: 'i1' });
});

test('only true applies; any other value falls through', () => {
  const classifier = createClassifier({
    id: 'truthy',
    rules: [
      { methods: ['POST'], pattern: /^\/x$/, class: OP_CLASS.SERIAL, when: () => 1, why: 'a truthy value is not true' },
      { methods: ['POST'], pattern: /^\/x$/, class: OP_CLASS.SERIAL, why: 'the fallback' },
    ],
  });
  assert.match(classifier.classify({ method: 'POST', path: '/x' }).why, /fallback/);
});

test('a when that is not a function is a manifest refusal', () => {
  assert.throws(() => createClassifier({
    id: 'bad',
    rules: [{ methods: ['POST'], pattern: /^\/x$/, class: OP_CLASS.SERIAL, when: true, why: 'x' }],
  }), code('bad_manifest'));
});

test('a when rule still plans as its class says', () => {
  const plan = planWrites([
    { id: 't1', method: 'POST', path: '/turns', payload: { conversation: 'c1', text: 'one' } },
    { id: 't2', method: 'POST', path: '/turns', payload: { conversation: 'c1', text: 'two' } },
    { id: 't3', method: 'POST', path: '/turns', payload: { text: 'three' } },
  ], { classifier: whenful() });
  assert.deepEqual(plan.superseded, ['t1']);
  assert.deepEqual(plan.cancellations, ['t1']);
  assert.equal(plan.calls.length, 2, 'the named turns coalesce, the unnamed one stays its own call');
});
