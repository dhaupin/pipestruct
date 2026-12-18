import test from 'node:test';
import assert from 'node:assert/strict';

import { PipeRefusal } from '../src/refusals.mjs';
import { packFromTable } from '../src/table.mjs';

const code = (name) => (error) => error instanceof PipeRefusal && error.code === name;

const pack = () => packFromTable({
  id: 'table-demo',
  rules: [
    { when: { class: 'coalescible', key: 'a' }, then: { verdict: 'HELD', action: 'merge', reason: 'key a merges' } },
    { when: { class: 'serial' }, then: { verdict: 'BOUNDED', action: 'forward', reason: 'serial is paced' } },
    { when: { id: 'leak' }, refuse: 'secret_in_payload', reason: 'the payload carries a token' },
  ],
});

test('a rule answers only when every field it names matches', () => {
  const decided = pack().decide({ event: { id: 'e1', class: 'coalescible', key: 'a' } });
  assert.equal(decided.action, 'merge');
  assert.equal(decided.reason, 'key a merges');

  // The class matches the first rule but the key does not, so it falls through
  // to no rule at all rather than to a half-match.
  const fell = pack().decide({ event: { id: 'e2', class: 'coalescible', key: 'b' } });
  assert.equal(fell.reason, 'no rule matched');
});

test('an event no rule matches forwards, and says why', () => {
  const decided = pack().decide({ event: { id: 'e3', class: 'read', key: 'c' } });
  assert.deepEqual([decided.verdict, decided.action, decided.reason], ['HELD', 'forward', 'no rule matched']);
});

test('a refusal rule refuses with its own code', () => {
  assert.throws(
    () => pack().decide({ event: { id: 'leak', class: 'read', key: 'd' } }),
    code('secret_in_payload'),
  );
});

test('a table that cannot be read unambiguously refuses at build time', () => {
  assert.throws(() => packFromTable({ id: 'x', rules: 'nope' }), code('bad_manifest'));
  assert.throws(() => packFromTable({ id: 'x', rules: [{ when: {} }] }), code('bad_manifest'));
  assert.throws(
    () => packFromTable({ id: 'x', rules: [{ when: {}, then: { verdict: 'HELD', action: 'merge', reason: 'r' }, refuse: 'bad_event' }] }),
    code('bad_manifest'),
  );
  assert.throws(
    () => packFromTable({ id: 'x', rules: [{ when: {}, then: { verdict: 'HELD', action: 'merge' } }] }),
    code('bad_manifest'),
  );
});

test('a table matches on primitives only, so a nested predicate refuses', () => {
  const nested = packFromTable({ id: 'x', rules: [{ when: { payload: { v: 1 } }, then: { verdict: 'HELD', action: 'forward', reason: 'r' } }] });
  assert.throws(() => nested.decide({ event: { id: 'e1', payload: { v: 1 } } }), code('bad_manifest'));
});
