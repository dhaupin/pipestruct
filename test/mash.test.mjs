import test from 'node:test';
import assert from 'node:assert/strict';

import { ACTION, OP_CLASS, VERDICT, decision } from '../src/contract.mjs';
import { PERMISSION, createFabric } from '../src/fabric.mjs';
import { runPipe } from '../src/harness.mjs';
import { LAYER } from '../src/layers.mjs';
import { RESTRICTIVENESS, mash } from '../src/mash.mjs';
import { createBudget } from '../src/levers.mjs';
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
