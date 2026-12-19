import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ACTION,
  ACTIONS,
  OP_CLASS,
  OP_CLASSES,
  VERDICT,
  VERDICTS,
  decision,
  isNonVerdict,
  isVerdict,
  receipt,
} from '../src/contract.mjs';
import { CODES, PipeRefusal, refuse } from '../src/refusals.mjs';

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
    (error) => error instanceof PipeRefusal && error.code === 'bad_event',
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
