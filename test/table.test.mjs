import test from 'node:test';
import assert from 'node:assert/strict';

import { PipeRefusal } from '../src/refusals.mjs';
import { packFromTable } from '../src/table.mjs';

const code = (name) => (error) => error instanceof PipeRefusal && error.code === name;

const FALLBACK = { verdict: 'HELD', action: 'forward', reason: 'no rule for this event' };

const pack = () => packFromTable({
  id: 'table-demo',
  fallback: FALLBACK,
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
  assert.equal(fell.reason, 'no rule for this event');
});

test('an event no rule matches answers with the fallback the table declared', () => {
  const decided = pack().decide({ event: { id: 'e3', class: 'read', key: 'c' } });
  assert.deepEqual([decided.verdict, decided.action, decided.reason], ['HELD', 'forward', 'no rule for this event']);

  // The fallback is the author's answer, not the engine's, so a table may deny
  // what it has no rule for as easily as it may forward it.
  const closed = packFromTable({
    id: 'table-closed',
    fallback: { verdict: 'LEAKED', action: 'drop', reason: 'no rule covers this event' },
    rules: [],
  });
  const denied = closed.decide({ event: { id: 'e4', class: 'read' } });
  assert.deepEqual([denied.verdict, denied.action, denied.reason], ['LEAKED', 'drop', 'no rule covers this event']);
});

// A default is the engine's policy. A table that says nothing about the events
// it has no rule for is a table that forwards everything it forgot, and the
// receipt would name the engine's words instead of the author's.
test('a table that does not say what happens to an unmatched event is refused', () => {
  const rules = [{ when: { class: 'read' }, then: { verdict: 'HELD', action: 'forward', reason: 'a read' } }];
  assert.throws(() => packFromTable({ id: 'x', rules }), code('bad_manifest'));
  assert.throws(() => packFromTable({ id: 'x', rules, fallback: null }), code('bad_manifest'));
  assert.throws(() => packFromTable({ id: 'x', rules, fallback: { verdict: 'HELD', action: 'forward' } }), code('bad_manifest'));
  assert.throws(() => packFromTable({ id: 'x', rules, fallback: { verdict: 'HELD', action: 'forward', reason: '' } }), code('bad_manifest'));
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
  const nested = packFromTable({ id: 'x', fallback: FALLBACK, rules: [{ when: { payload: { v: 1 } }, then: { verdict: 'HELD', action: 'forward', reason: 'r' } }] });
  assert.throws(() => nested.decide({ event: { id: 'e1', payload: { v: 1 } } }), code('bad_manifest'));
});

// A rule that refuses carries a code, and the loader checked it with `typeof`
// alone. An empty string is a string, so it passed, and then `decide` asked
// `if (rule.refuse)` - which is false for `''` - fell through to `rule.then`,
// which the same rule was not allowed to have, and threw
// `TypeError: Cannot read properties of undefined (reading 'verdict')` out of a
// manifest that had already been accepted. A table is data a caller writes, so
// every way it can be wrong is a refusal at load, not a crash at decide.
test('a rule whose refuse is not a code is refused when the table is built', () => {
  for (const refuse of ['', null, 7, {}, []]) {
    assert.throws(
      () => packFromTable({ id: 'table-bad', fallback: FALLBACK, rules: [{ when: { id: 'leak' }, refuse }] }),
      code('bad_manifest'),
      `refuse ${JSON.stringify(refuse)} must not build`,
    );
  }
});

test('a rule that carries a code still refuses at decide, with its reason', () => {
  const pack = packFromTable({
    id: 'table-refuses',
    fallback: FALLBACK,
    rules: [{ when: { id: 'leak' }, refuse: 'secret_in_payload', reason: 'the payload carries a token' }],
  });
  assert.throws(
    () => pack.decide({ event: { id: 'leak', class: 'serial' } }),
    (error) => error instanceof PipeRefusal && error.code === 'secret_in_payload' && /leak: the payload carries a token/.test(error.detail),
  );
});
