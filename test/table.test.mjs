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

test('a refusing table names a non-string event id without throwing', () => {
  const pack = packFromTable({
    id: 'table-refuses',
    fallback: FALLBACK,
    rules: [{ when: { class: 'serial' }, refuse: 'secret_in_payload', reason: 'serial is refused' }],
  });
  assert.throws(
    () => pack.decide({ event: { id: Symbol('leak'), class: 'serial' } }),
    (error) => error instanceof PipeRefusal && error.code === 'secret_in_payload' && /Symbol\(leak\)/.test(error.detail),
  );
});

test('a table that cannot be read unambiguously refuses at build time', () => {
  assert.throws(() => packFromTable({ id: 'x', rules: 'nope' }), code('bad_manifest'));
  assert.throws(() => packFromTable(Object.create({ id: 'x', rules: [], fallback: { verdict: 'HELD', action: 'forward', reason: 'r' } })), code('bad_manifest'));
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

test('a table matches on primitives only, so a nested predicate refuses at load', () => {
  // It refused at decide before, which meant a manifest the loader accepted
  // answered the first event with a refusal about its own shape. A table is
  // data a caller writes, so the wrong shape is refused when it is built.
  assert.throws(
    () => packFromTable({ id: 'x', fallback: FALLBACK, rules: [{ when: { payload: { v: 1 } }, then: { verdict: 'HELD', action: 'forward', reason: 'r' } }] }),
    code('bad_manifest'),
  );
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

// `typeof [] === 'object'`, so `"when": []` passed the loader and
// `Object.entries([])` is empty, which made the rule match every event and
// shadow the fallback the loader exists to require. A `when` is a map of
// field to primitive, and an empty one is the same mistake written as `{}`.
test('a when that is not a field map is refused when the table is built', () => {
  for (const when of [[], {}, 'class', 7, null]) {
    assert.throws(
      () => packFromTable({ id: 'table-bad', fallback: FALLBACK, rules: [{ when, then: { verdict: 'HELD', action: 'forward', reason: 'r' } }] }),
      code('bad_manifest'),
      `when ${JSON.stringify(when)} must not build`,
    );
  }
});

// A table is data a caller writes, and `null` is a shape the loader can be
// handed. It was a TypeError out of a destructuring pattern, which is a stack
// where the contract promises `bad_manifest`.
test('a table pack that is not an object is a refusal', () => {
  for (const spec of [null, undefined, 'table', 7, []]) {
    assert.throws(() => packFromTable(spec), code('bad_manifest'), `${JSON.stringify(spec)} must be refused`);
  }
});

test('a table decider called without an event is bad_event', () => {
  for (const context of [undefined, null, {}, { event: null }, { event: [] }, []]) {
    assert.throws(
      () => pack().decide(context),
      code('bad_event'),
      `context ${JSON.stringify(context)} must be refused`,
    );
  }
});

test('a table reads its answers and the event from own fields', () => {
  const inherited = Object.assign(Object.create({ verdict: 'HELD', action: 'forward', reason: 'prototype' }), {});
  assert.throws(
    () => packFromTable({ id: 'table-own', fallback: inherited, rules: [] }),
    code('bad_manifest'),
    'a fallback cannot be supplied by a prototype',
  );
  assert.throws(
    () => packFromTable({
      id: 'table-own',
      fallback: FALLBACK,
      rules: [{ when: Object.create({ class: 'serial' }), then: { verdict: 'HELD', action: 'forward', reason: 'r' } }],
    }),
    code('bad_manifest'),
    'a when cannot be supplied by a prototype',
  );
  const pack = packFromTable({
    id: 'table-own',
    fallback: FALLBACK,
    rules: [{ when: { class: 'serial' }, then: { verdict: 'HELD', action: 'forward', reason: 'r' } }],
  });
  const event = Object.create({ class: 'serial' });
  assert.equal(pack.decide({ event }).reason, FALLBACK.reason);
});

test('a rule reason is a non-empty string when a refusal carries one', () => {
  const base = { when: { class: 'serial' }, refuse: 'bad_event' };
  for (const reason of ['', Object.create(null), 7]) {
    assert.throws(
      () => packFromTable({ id: 'table-reason', fallback: FALLBACK, rules: [{ ...base, reason }] }),
      code('bad_manifest'),
    );
  }
});

test('a loaded table copies its answers and properties, so a later manifest mutation cannot rewrite a decision', () => {
  const context = { allowed: 'yes' };
  const declaration = {
    id: 'table-copy',
    properties: ['priority'],
    fallback: FALLBACK,
    rules: [{
      when: { class: 'serial' },
      then: { verdict: 'HELD', action: 'forward', reason: 'r', extra: { mergeMode: 'coalesce', context } },
    }],
  };
  const loaded = packFromTable(declaration);
  declaration.properties[0] = 'other';
  declaration.rules[0].then.extra.context.allowed = 'no';
  const decided = loaded.decide({ event: { class: 'serial' } });
  assert.deepEqual(loaded.properties, ['priority']);
  assert.equal(decided.extra.context.allowed, 'yes');
  assert.equal(Object.isFrozen(loaded.properties), true);
});

test('a table pack is frozen, so decide cannot be replaced after load', () => {
  const loaded = pack();
  assert.throws(() => { loaded.decide = () => ({ verdict: 'HELD', action: 'drop', reason: 'forged' }); }, TypeError);
});

test('a table declaration getter that throws is bad_manifest, not a TypeError', () => {
  assert.throws(
    () => packFromTable({ get id() { throw new Error('boom'); } }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_manifest',
  );
  assert.throws(
    () => packFromTable({
      id: 'rules-once',
      fallback: { verdict: 'HELD', action: 'forward', reason: 'r' },
      rules: [new Proxy({}, { ownKeys() { throw new Error('boom'); } })],
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_manifest',
  );
});

test('a table decide refuses an event whose fields throw, not a TypeError', () => {
  const event = { get id() { throw new Error('boom'); } };
  assert.throws(() => pack().decide({ event }), code('bad_event'));
});

test('a table rule whose nested when or extra throws is bad_manifest', () => {
  const when = new Proxy({ class: 'serial' }, {
    get(target, key) { if (key === 'class') throw new Error('boom'); return target[key]; },
  });
  assert.throws(() => packFromTable({
    id: 'when-boom', fallback: FALLBACK, rules: [{ when, then: { verdict: 'HELD', action: 'forward', reason: 'r' } }],
  }), code('bad_manifest'));

  const extra = new Proxy({ mergeMode: 'coalesce' }, {
    get(target, key) { if (key === 'mergeMode') throw new Error('boom'); return target[key]; },
  });
  assert.throws(() => packFromTable({
    id: 'extra-boom', fallback: FALLBACK, rules: [{
      when: { class: 'serial' },
      then: { verdict: 'HELD', action: 'merge', reason: 'r', extra },
    }],
  }), code('bad_manifest'));
});
