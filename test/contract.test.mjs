import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ACTION,
  ACTIONS,
  OP_CLASS,
  OP_CLASSES,
  VERDICT,
  VERDICTS,
  assertDecision,
  decision,
  isNonVerdict,
  isVerdict,
  receipt,
} from '../src/contract.mjs';
import { CODES, PipeRefusal, refuse } from '../src/refusals.mjs';
import { copyFrozen } from '../src/copy.mjs';

test('the verdict vocabulary is closed', () => {
  assert.deepEqual(VERDICTS, ['HELD', 'SHAPED', 'LEAKED', 'BOUNDED', 'skipped', 'unreadable']);
  assert.equal(isVerdict('HELD'), true);
  assert.equal(isVerdict('helped'), false);
});

test('only skipped and unreadable are non-verdicts', () => {
  assert.equal(isNonVerdict(VERDICT.SKIPPED), true);
  assert.equal(isNonVerdict(VERDICT.UNREADABLE), true);
  assert.equal(isNonVerdict(VERDICT.HELD), false);
});

test('the action and class tables are closed too', () => {
  assert.deepEqual(ACTIONS, ['forward', 'merge', 'defer', 'drop', 'degrade']);
  assert.deepEqual(OP_CLASSES, ['read', 'squashable', 'coalescible', 'serial']);
  assert.equal(OP_CLASS.SERIAL, 'serial');
});

test('a decision outside the vocabulary is a refusal, not a finding', () => {
  assert.throws(
    () => decision({ verdict: 'MAYBE', action: ACTION.FORWARD, reason: 'x' }),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_verdict',
  );
  assert.throws(
    () => decision({ verdict: VERDICT.HELD, action: 'send', reason: 'x' }),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_action',
  );
  assert.throws(
    () => decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: '' }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_decision',
  );
});

test('a receipt names the pipe, the event and the reason', () => {
  const decided = decision({
    verdict: VERDICT.SHAPED,
    action: ACTION.FORWARD,
    reason: 'coalesced',
    key: 'repo:a',
  });
  const row = receipt({
    pipe: 'pipe-write-coalesce',
    event: { id: 'e1', key: 'repo:a', class: OP_CLASS.COALESCIBLE },
    decided,
  });
  assert.equal(row.pipe, 'pipe-write-coalesce');
  assert.equal(row.event, 'e1');
  assert.equal(row.verdict, 'SHAPED');
  assert.equal(row.reason, 'coalesced');
});

test('a receipt copies and freezes its attribution and outcome, so nested evidence cannot be relabelled', () => {
  const decided = decision({ verdict: VERDICT.SHAPED, action: ACTION.FORWARD, reason: 'r' });
  const row = receipt({
    pipe: 'p',
    event: { id: 'e1', key: null, class: OP_CLASS.SERIAL },
    decided,
    attribution: { consumer: 'tenant-a', capability: 'pipe:p', budget: 1, remaining: 0 },
    outcome: { rendering: 'virtual', bytes: 2 },
  });
  assert.throws(() => { row.attribution.consumer = 'tenant-b'; }, TypeError);
  assert.throws(() => { row.outcome.rendering = 'http'; }, TypeError);
  assert.equal(row.attribution.consumer, 'tenant-a');
  assert.equal(row.outcome.rendering, 'virtual');
});

test('an unregistered refusal code becomes unregistered_code', () => {
  assert.ok(CODES.includes('unarmed_rendering'));
  assert.throws(
    () => refuse('typo_that_is_not_registered'),
    (error) =>
      error instanceof PipeRefusal &&
      error.code === 'unregistered_code' &&
      error.registered === false,
  );
});

test('a registered refusal keeps its code', () => {
  assert.throws(
    () => refuse('unarmed_rendering', 'forge'),
    (error) => error.code === 'unarmed_rendering' && /pipestruct_unarmed_rendering: forge/.test(error.message),
  );
});

// decision() refuses these, so a decider that hands back a raw object must be
// refused too. The harness checked the verdict and the action and stopped
// there, which let a receipt carry no reason at all, or a reason that is not a
// string, while the run reported success.
test('a raw decision crosses the same door as decision()', () => {
  for (const decided of [
    null,
    [],
    'decision',
    { verdict: VERDICT.HELD, action: ACTION.FORWARD },
    { verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: '' },
    { verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: { $ne: null } },
    { verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'x', key: 7 },
    { verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'x', key: '' },
    { verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'x', extra: { mergeMode: 'squashh' } },
    { verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'x', extra: { mergeMode: 'COALESCE' } },
  ]) {
    assert.throws(() => assertDecision(decided), (error) => error instanceof PipeRefusal && error.code === 'bad_decision',
      `expected a refusal for ${JSON.stringify(decided)}`);
  }
});

test('a decision whose fields cannot be read is a refusal, not a stack', () => {
  const hiddenKeys = new Proxy({}, { ownKeys() { throw new Error('no keys'); } });
  const hidingExtra = {
    verdict: VERDICT.HELD,
    action: ACTION.FORWARD,
    reason: 'x',
    extra: new Proxy({}, { ownKeys() { throw new Error('no extra keys'); } }),
  };
  for (const decided of [
    hiddenKeys,
    { verdict: VERDICT.HELD, action: ACTION.FORWARD, get reason() { throw new Error('no reason'); } },
    hidingExtra,
  ]) {
    assert.throws(
      () => assertDecision(decided),
      (error) => error instanceof PipeRefusal && error.code === 'bad_decision' && /could not be read/.test(error.detail),
    );
  }
});

test('a decision and its extra read own fields, not a prototype', () => {
  const inherited = Object.create({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'from a prototype' });
  assert.throws(() => assertDecision(inherited), (error) => error instanceof PipeRefusal && error.code === 'unknown_verdict');

  const extra = Object.create({ mergeMode: 'squash' });
  const decided = assertDecision({ verdict: VERDICT.HELD, action: ACTION.MERGE, reason: 'own', extra });
  assert.equal(decided.extra.mergeMode, undefined, 'an inherited merge mode is not the decision mode');
  assert.equal(Object.hasOwn(decided.extra, 'mergeMode'), false);
});

test('a merge mode is one of the two the frame has, and decision() says so too', () => {
  assert.equal(assertDecision({ verdict: VERDICT.HELD, action: ACTION.MERGE, reason: 'r', extra: { mergeMode: 'squash' } }).reason, 'r');
  assert.throws(
    () => decision({ verdict: VERDICT.HELD, action: ACTION.MERGE, reason: 'r', extra: { mergeMode: 'append' } }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_decision',
  );
});

test('a value a copy cannot read is bad_event, not a TypeError', () => {
  const hostile = new Proxy({}, {
    getPrototypeOf() { throw new Error('boom'); },
    ownKeys() { throw new Error('boom'); },
  });
  assert.throws(
    () => copyFrozen(hostile),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event',
  );
});
