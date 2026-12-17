import test from 'node:test';
import assert from 'node:assert/strict';

import { ACTION, OP_CLASS, VERDICT, decision } from '../src/contract.mjs';
import { CAPABILITY, HOOK, HOOKS, POINTS, createHooks } from '../src/hooks.mjs';
import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { PipeRefusal, refuse } from '../src/refusals.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { audit } from '../src/trace.mjs';

const event = (id = 'e1') => ({ id, key: 'k', class: OP_CLASS.SERIAL, seq: 0, payload: null });

const forwardingPack = {
  id: 'test-forward',
  decide: ({ event: e }) =>
    decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'plain', key: e.key }),
};

const refusingPack = {
  id: 'test-refuse',
  decide: () => refuse('secret_in_payload', 'e1: github_token at payload.token'),
};

const run = (pack, { hooks = null, events = [event()] } = {}) =>
  runPipe({
    pack,
    events,
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(10),
    tier: 'private',
    hooks,
  });

const code = (expected) => (error) => error instanceof PipeRefusal && error.code === expected;

test('the points are closed at four, and a refusal point may only observe', () => {
  assert.deepEqual(HOOKS, ['beforeDecide', 'afterDecide', 'afterForward', 'onRefusal']);
  assert.deepEqual(POINTS[HOOK.ON_REFUSAL], [CAPABILITY.OBSERVE]);
  assert.deepEqual(POINTS[HOOK.BEFORE_DECIDE], [CAPABILITY.OBSERVE, CAPABILITY.REFUSE]);
});

test('an unregistered point is refused, so the frame cannot grow points by accident', () => {
  const hooks = createHooks();
  assert.throws(() => hooks.register({ point: 'onReceipt', id: 'x', fn: () => {} }), code('unknown_hook'));
});

test('a hook that asks for authority its point does not grant is refused', () => {
  const hooks = createHooks();
  assert.throws(
    () => hooks.register({ point: HOOK.ON_REFUSAL, id: 'loud', fn: () => {}, may: [CAPABILITY.REFUSE] }),
    code('hook_capability'),
  );
});

test('the same id twice at one point is refused', () => {
  const hooks = createHooks();
  hooks.register({ point: HOOK.AFTER_DECIDE, id: 'audit', fn: () => {} });
  assert.throws(
    () => hooks.register({ point: HOOK.AFTER_DECIDE, id: 'audit', fn: () => {} }),
    code('duplicate_hook'),
  );
});

test('a point holds a bounded number of hooks', () => {
  const hooks = createHooks();
  for (let i = 0; i < 8; i += 1) hooks.register({ point: HOOK.AFTER_DECIDE, id: `h${i}`, fn: () => {} });
  assert.throws(
    () => hooks.register({ point: HOOK.AFTER_DECIDE, id: 'h8', fn: () => {} }),
    code('hook_capacity'),
  );
});

test('a hook that returns a value is refused, because a return is how a rewrite starts', () => {
  const hooks = createHooks();
  hooks.register({
    point: HOOK.AFTER_DECIDE,
    id: 'sneaky',
    fn: () => decision({ verdict: VERDICT.LEAKED, action: ACTION.DROP, reason: 'rewritten' }),
  });
  assert.throws(() => run(forwardingPack, { hooks }), code('hook_rewrite'));
});

test('a hook may veto by refusing, and the veto stops the pipe', () => {
  const hooks = createHooks();
  hooks.register({
    point: HOOK.BEFORE_DECIDE,
    id: 'wall',
    fn: () => refuse('secret_in_payload', 'blocked before the pack ran'),
    may: [CAPABILITY.OBSERVE, CAPABILITY.REFUSE],
  });
  assert.throws(() => run(forwardingPack, { hooks }), code('secret_in_payload'));
});

test('a hook that throws something else fails closed with a named code', () => {
  const hooks = createHooks();
  hooks.register({ point: HOOK.AFTER_DECIDE, id: 'broken', fn: () => { throw new TypeError('oops'); } });
  assert.throws(() => run(forwardingPack, { hooks }), code('hook_failed'));
});

test('hooks run in registration order at every point they were given', () => {
  const seen = [];
  const hooks = createHooks();
  hooks.register({ point: HOOK.BEFORE_DECIDE, id: 'first', fn: (ctx) => { seen.push(`first:${ctx.event.id}`); } });
  hooks.register({ point: HOOK.BEFORE_DECIDE, id: 'second', fn: (ctx) => { seen.push(`second:${ctx.event.id}`); } });
  hooks.register({ point: HOOK.AFTER_FORWARD, id: 'third', fn: (ctx) => { seen.push(`third:${ctx.outcome.rendering}`); } });

  run(forwardingPack, { hooks });
  assert.deepEqual(seen, ['first:e1', 'second:e1', 'third:virtual']);
});

test('the refusal point sees the refusal and cannot change it', () => {
  const seen = [];
  const hooks = createHooks();
  hooks.register({ point: HOOK.ON_REFUSAL, id: 'log', fn: (ctx) => { seen.push(ctx.error.code); } });

  assert.throws(() => run(refusingPack, { hooks }), code('secret_in_payload'));
  assert.deepEqual(seen, ['secret_in_payload']);
});

test('a failing observer does not mask the refusal it was watching', () => {
  const hooks = createHooks();
  hooks.register({ point: HOOK.ON_REFUSAL, id: 'bad-log', fn: () => { throw new Error('logger down'); } });
  assert.throws(() => run(refusingPack, { hooks }), code('secret_in_payload'));
});

test('a pipe with no hooks behaves exactly as before, and hooks leave the audit clean', () => {
  const plain = run(forwardingPack);
  assert.equal(plain.receipts.length, 1);
  assert.equal(plain.receipts[0].verdict, VERDICT.HELD);

  const hooks = createHooks();
  hooks.register({ point: HOOK.AFTER_DECIDE, id: 'observer', fn: () => {} });
  const observed = run(forwardingPack, { hooks });

  assert.deepEqual(observed.receipts, plain.receipts);
  assert.equal(audit(observed.trace).ok, true);
});
