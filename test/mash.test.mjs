import test from 'node:test';
import assert from 'node:assert/strict';

import { ACTION, OP_CLASS, VERDICT, decision } from '../src/contract.mjs';
import { PERMISSION, createFabric } from '../src/fabric.mjs';
import { runPipe } from '../src/harness.mjs';
import { LAYER } from '../src/layers.mjs';
import { RESTRICTIVENESS, mash } from '../src/mash.mjs';
import { createBudget } from '../src/levers.mjs';
import { createHooks } from '../src/hooks.mjs';
import { PipeRefusal, refuse } from '../src/refusals.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';

const code = (expected) => (error) => error instanceof PipeRefusal && error.code === expected;

const event = (id = 'e1') => ({ id, key: 'k', class: OP_CLASS.SERIAL, seq: 0, payload: null });

const pack = (id, action, extra = {}) => ({
  id,
  decide: ({ event: e }) =>
    // maxAgeMs is present on every member so a DEFER is a legal decision.
    decision({ verdict: VERDICT.HELD, action, reason: id, key: e.key, extra: { maxAgeMs: 1000 }, ...extra }),
});

const run = (p, options = {}) =>
  runPipe({
    pack: p,
    events: [event()],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(10),
    tier: 'private',
    ...options,
  }).receipts;

test('a mash is frozen, so its composition cannot be rewritten after it was built', () => {
  const composed = mash([pack('a', ACTION.FORWARD), pack('b', ACTION.DROP)]);
  assert.throws(() => { composed.decide = () => { throw new Error('replacement'); }; }, TypeError);
  assert.throws(() => { composed.members = []; }, TypeError);
});

test('a mash takes the strictest decision its members reached', () => {
  const both = mash([pack('a', ACTION.FORWARD), pack('b', ACTION.DROP)]);
  const receipts = run(both);
  assert.equal(receipts[0].action, ACTION.DROP);
  // The receipt names the member that decided, so a mash stays auditable.
  assert.match(receipts[0].reason, /^b:/);
});

test('the order of the members cannot change the answer', () => {
  const forwards = pack('a', ACTION.FORWARD);
  const drops = pack('b', ACTION.DROP);
  assert.equal(run(mash([forwards, drops]))[0].action, ACTION.DROP);
  assert.equal(run(mash([drops, forwards]))[0].action, ACTION.DROP);
});

test('a mash is never less restrictive than any of its members', () => {
  // Coalescible, so that a MERGE decision is a legal answer rather than a
  // refusal about the event class.
  const coalescible = { ...event(), class: OP_CLASS.COALESCIBLE };
  const actions = Object.keys(RESTRICTIVENESS);
  for (const left of actions) {
    for (const right of actions) {
      const out = run(mash([pack('l', left), pack('r', right)]), { events: [coalescible] })[0].action;
      const floor = Math.max(RESTRICTIVENESS[left], RESTRICTIVENESS[right]);
      assert.equal(RESTRICTIVENESS[out], floor, `${left} + ${right} became ${out}`);
    }
  }
});

test('a member that does not apply is not consulted, and none applying is a forward', () => {
  const never = { ...pack('never', ACTION.DROP), appliesTo: () => false };
  const out = run(mash([never]))[0];
  assert.equal(out.action, ACTION.FORWARD);
  assert.equal(out.reason, 'no member applies');
});

test('a refusal in any member stops the mash, and the refusal is the member\'s', () => {
  const boom = { id: 'boom', decide: () => refuse('secret_in_payload', 'token at payload.token') };
  assert.throws(() => run(mash([pack('a', ACTION.FORWARD), boom])), code('secret_in_payload'));
});

test('a member decide that throws is bad_mash, and a refusal keeps its code', () => {
  const broken = {
    ...pack('broken', ACTION.FORWARD),
    decide() { throw new Error('no decision'); },
  };
  assert.throws(() => mash([broken]).decide({ event: event() }), code('bad_mash'));
  const refusing = {
    ...pack('refusing', ACTION.FORWARD),
    decide() { refuse('secret_in_payload', 'the member saw a token'); },
  };
  assert.throws(() => mash([refusing]).decide({ event: event() }), code('secret_in_payload'));
});

test('member hooks run through the mash, in member order', () => {
  const seen = [];
  // A hook returns nothing: `() => seen.push('a')` returns a length, which the
  // rule refuses as a rewrite.
  const a = { ...pack('a', ACTION.FORWARD), hooks: { afterDecide: () => { seen.push('a'); } } };
  const b = { ...pack('b', ACTION.FORWARD), hooks: { afterDecide: () => { seen.push('b'); } } };
  run(mash([a, b]));
  assert.deepEqual(seen, ['a', 'b']);
});

test('a mash with no members, or a member that is not a pack, is refused', () => {
  assert.throws(() => mash([]), code('bad_mash'));
  assert.throws(() => mash([{ id: 'x' }]), code('bad_mash'));
  assert.throws(() => mash([{ decide: () => {} }]), code('bad_mash'));
});

test('a mash cannot hide a member the registry never approved', () => {
  const fabric = createFabric();
  fabric.object({ kind: 'pipe', id: 'approved' });
  fabric.object({ kind: 'pipe', id: 'mash:all' });
  fabric.group({ id: 'g', permissions: ['observe', 'decide'], objects: ['pipe:approved', 'pipe:mash:all'] });
  const traveler = fabric.init({ id: 'p', layer: LAYER.PACKS, groups: ['g'] });

  const approved = pack('approved', ACTION.FORWARD);
  const smuggled = pack('unapproved', ACTION.DROP);

  assert.throws(
    () => run(mash([approved, smuggled], { id: 'mash:all' }), { fabric, traveler }),
    (error) => code('not_granted')(error) && /unapproved/.test(error.message),
  );

  // The same mash without the smuggled member runs, so the refusal was the
  // member and not the mash.
  assert.equal(run(mash([approved], { id: 'mash:all' }), { fabric, traveler })[0].action, ACTION.FORWARD);
});

// The mash compared actions and then built its answer with decision(), which
// fills in a reason. A member that named none became "pipe: " and the audit
// called it named, so the frame wrote a reason nobody gave.
test('a member that cannot name its reason stops the mash', () => {
  const mute = mash([{ id: 'pipe-mute', decide: () => ({ verdict: VERDICT.HELD, action: ACTION.FORWARD }) }], { id: 'mash-mute' });

  assert.throws(() => runPipe({
    pack: mute,
    events: [event('e1')],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(5),
    tier: 'private',
  }), code('bad_decision'), 'a mash must not invent the reason a member omitted');
});

// An action the contract refuses is not "less restrictive". It used to be
// outranked into silence by a member that decided properly.
test('a member with an action outside the vocabulary stops the mash', () => {
  const typo = mash([
    { id: 'pipe-a', decide: () => decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'plain' }) },
    { id: 'pipe-b', decide: () => ({ verdict: VERDICT.HELD, action: 'forwrd', reason: 'typo' }) },
  ], { id: 'mash-typo' });

  assert.throws(() => runPipe({
    pack: typo,
    events: [event('e1')],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(5),
    tier: 'private',
  }), code('unknown_action'), 'a typo must not become a forward');
});

// A mash is a composition, not a laundering surface. A member's hook answers to
// the same rule a pack's does — a return value is how a rewrite starts, so any
// value is refused — and the refusal names the member, because "the mash
// returned a value" sends the reader to the wrong file.
test('a member is read once, so a stateful field cannot change after the gate', () => {
  let reads = 0;
  const hooks = {};
  Object.defineProperty(hooks, 'afterDecide', {
    enumerable: true,
    get() {
      reads += 1;
      if (reads > 1) throw new Error('second read');
      return () => {};
    },
  });
  const composed = mash([{ ...pack('a', ACTION.FORWARD), hooks }]);
  assert.equal(typeof composed.hooks.afterDecide, 'function');

  assert.throws(
    () => mash([{ get id() { throw new Error('id boom'); }, decide: () => ({}) }]),
    code('bad_mash'),
  );
  assert.throws(
    () => mash([{ id: 'a', get decide() { throw new Error('decide boom'); } }]),
    code('bad_mash'),
  );
});

test('a member hook table inherited from a prototype is not run by a mash', () => {
  const proto = { hooks: { afterDecide: () => { throw new Error('inherited member hook ran'); } } };
  const member = Object.assign(Object.create(proto), pack('a', ACTION.FORWARD));
  const composed = mash([member]);
  assert.doesNotThrow(() => composed.hooks.afterDecide?.({}));
  assert.equal(composed.hooks.afterDecide, undefined);
});

test('a member hook that returns a value is refused, not ignored', () => {
  const a = { ...pack('a', ACTION.FORWARD), hooks: { afterDecide: () => ({ action: 'drop' }) } };
  assert.throws(() => run(mash([pack('b', ACTION.FORWARD), a])), code('hook_rewrite'));
});

test('a member hook that throws is hook_failed, and names the member', () => {
  const a = { ...pack('member-a', ACTION.FORWARD), hooks: { afterDecide: () => { throw new Error('boom'); } } };
  assert.throws(
    () => run(mash([pack('member-b', ACTION.FORWARD), a])),
    // The mash's own id is `mash(member-b+member-a)`, so a substring match
    // would pass on the wrong name. The member comes first or it is not named.
    (error) => error instanceof PipeRefusal && error.code === 'hook_failed' && /^member-a at afterDecide/.test(error.detail),
  );
});

// The registry runner and the pack runner disown a promise, so an async hook's
// rejection cannot surface as an unhandled one and take the process down. The
// mash kept its own copy of the loop, so it did not: a member's `async` hook was
// refused as "returned a value" - true, and the wrong mistake - while the
// promise it had already started was dropped, and its rejection became an
// unhandled one. One rule, one implementation, or the copies drift.
test('a member hook that is async is refused for being async, and its rejection is disowned', async () => {
  const seen = [];
  const onUnhandled = (reason) => seen.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const a = { ...pack('member-a', ACTION.FORWARD), hooks: { afterDecide: async () => { throw new Error('boom'); } } };
    assert.throws(
      () => run(mash([pack('member-b', ACTION.FORWARD), a])),
      (error) => error instanceof PipeRefusal
        && error.code === 'hook_rewrite'
        && /^member-a at afterDecide returned a promise, and a hook is synchronous$/.test(error.detail),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(seen, [], 'a disowned promise must not reach the process as an unhandled rejection');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('a member hook and a registered hook answer the same way to the same return', () => {
  const answers = (label, fn) => {
    const hooks = createHooks();
    hooks.register({ point: 'beforeDecide', id: label, fn });
    try {
      hooks.run('beforeDecide', {});
      return 'allowed';
    } catch (error) {
      return `${error.code}: ${error.detail.replace(/^[^ ]+ at beforeDecide /, '')}`;
    }
  };
  const mashes = (label, fn) => {
    try {
      mash([{ ...pack(label, ACTION.FORWARD), hooks: { beforeDecide: fn } }]).hooks.beforeDecide({});
      return 'allowed';
    } catch (error) {
      return `${error.code}: ${error.detail.replace(/^[^ ]+ at beforeDecide /, '')}`;
    }
  };
  for (const [label, fn] of [
    ['returns-nothing', () => undefined],
    ['returns-a-value', () => ({ action: 'drop' })],
    ['returns-null', () => null],
    ['throws', () => { throw new Error('boom'); }],
  ]) {
    assert.equal(mashes(label, fn), answers(label, fn), `${label} must answer the same in a mash as in the registry`);
  }
});

// A mash is a pack, so its own id is a string and its members cross the same
// hook door a loaded pack does. A member whose hook is not a function used to
// be skipped silently here while the loader would have refused it.
test('a mash refuses a bad id, a bad options object and a member hook the loader refuses', () => {
  const forward = pack('a', ACTION.FORWARD);
  for (const id of [7, '', null]) {
    assert.throws(() => mash([forward], { id }), code('bad_mash'), `id ${JSON.stringify(id)} must be refused`);
  }
  assert.throws(() => mash([forward], null), code('bad_mash'));
  assert.throws(() => mash([forward], []), code('bad_mash'));
  assert.throws(
    () => mash([{ ...pack('a', ACTION.FORWARD), hooks: { beforeDecide: 5 } }]),
    code('hook_capability'),
  );
  assert.throws(
    () => mash([{ ...pack('a', ACTION.FORWARD), hooks: 'beforeDecide' }]),
    code('hook_capability'),
  );
});

test('a mash decider called without an event is bad_event', () => {
  const composed = mash([pack('a', ACTION.FORWARD)]);
  for (const context of [undefined, null, {}, { event: null }, { event: [] }, []]) {
    assert.throws(
      () => composed.decide(context),
      code('bad_event'),
      `context ${JSON.stringify(context)} must be refused`,
    );
  }
});

test('a member appliesTo that throws is a bad_mash refusal, not a stack', () => {
  const broken = {
    ...pack('broken', ACTION.FORWARD),
    appliesTo() { throw new Error('no answer'); },
  };
  const combined = mash([broken]);
  assert.throws(() => combined.appliesTo(event()), code('bad_mash'));
  assert.throws(() => combined.decide({ event: event() }), code('bad_mash'));

  const refusing = {
    ...pack('refusing', ACTION.FORWARD),
    appliesTo() { refuse('secret_in_payload', 'the predicate saw a token'); },
  };
  assert.throws(() => mash([refusing]).appliesTo(event()), code('secret_in_payload'), 'a member refusal keeps its own code');
});

test('a member appliesTo is read from its own fields', () => {
  const member = Object.assign(
    Object.create({ appliesTo: () => false }),
    {
      id: 'member',
      decide: () => decision({ verdict: VERDICT.HELD, action: ACTION.DROP, reason: 'own decision' }),
    },
  );
  const combined = mash([member]);
  const decided = combined.decide({ event: { id: 'e', class: 'serial' } });
  assert.equal(decided.action, ACTION.DROP);
  assert.equal(decided.reason, 'member: own decision');
});

test('a mash options getter that throws is bad_mash, not a TypeError', () => {
  const pack = { id: 'member', decide: () => decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'r' }) };
  assert.throws(
    () => mash([pack], { get id() { throw new Error('boom'); } }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_mash',
  );
});
