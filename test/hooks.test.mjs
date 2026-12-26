import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadPack } from '../src/packs.mjs';

import { ACTION, OP_CLASS, VERDICT, decision } from '../src/contract.mjs';
import { CAPABILITY, HOOK, HOOKS, POINTS, callHook, createHooks, runPackHooks } from '../src/hooks.mjs';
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

test('an observe-only hook cannot stop the pipe by throwing a refusal', () => {
  const hooks = createHooks();
  hooks.register({
    point: HOOK.AFTER_DECIDE,
    id: 'quiet',
    fn: () => refuse('secret_in_payload', 'I only asked to watch'),
  });
  assert.throws(() => run(forwardingPack, { hooks }), code('hook_capability'));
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

test('a pack onRefusal sees the refusal and cannot replace it', () => {
  const seen = [];
  const pack = {
    ...refusingPack,
    id: 'pack-refuse',
    hooks: { onRefusal: ({ error }) => { seen.push(error.code); throw new Error('logger down'); } },
  };
  assert.throws(() => run(pack), code('secret_in_payload'));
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

test('a pack may carry its own hooks, and they run on its own events', () => {
  const seen = [];
  const pack = {
    ...forwardingPack,
    id: 'pack-with-hooks',
    hooks: {
      beforeDecide: ({ event: e }) => { seen.push(`before:${e.id}`); },
      afterDecide: ({ decided }) => { seen.push(`after:${decided.verdict}`); },
      afterForward: ({ outcome }) => { seen.push(`forward:${outcome.rendering}`); },
    },
  };

  runPipe({
    pack,
    events: [event('a'), event('b')],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(10),
    tier: 'private',
  });

  assert.deepEqual(seen, [
    'before:a', 'after:HELD', 'forward:virtual',
    'before:b', 'after:HELD', 'forward:virtual',
  ]);
});

test('a pack hook that returns a value is refused, same rule as a registry hook', () => {
  const pack = { ...forwardingPack, hooks: { afterDecide: () => ({ verdict: 'LEAKED' }) } };
  assert.throws(() => run(pack), code('hook_rewrite'));
});

test('a pack hook may veto, and an unknown point is refused before the first event', () => {
  const vetoing = {
    ...forwardingPack,
    hooks: { beforeDecide: () => refuse('secret_in_payload', 'no') },
  };
  assert.throws(() => run(vetoing), code('secret_in_payload'));

  const wrongPoint = { ...forwardingPack, hooks: { onReceipt: () => {} } };
  assert.throws(() => run(wrongPoint), code('unknown_hook'));

  const notAFunction = { ...forwardingPack, hooks: { afterDecide: 'nope' } };
  assert.throws(() => run(notAFunction), code('hook_capability'));
});

test('pack hooks are scoped to their own pipe and never see another pipe', () => {
  let seenByA = 0;
  const a = { ...forwardingPack, id: 'a', hooks: { beforeDecide: () => { seenByA += 1; } } };
  const b = { ...forwardingPack, id: 'b' };

  run(a);
  run(b);
  run(b);

  assert.equal(seenByA, 1, 'a saw another pipe');
});

test('a manifest declares a hook by export name, and the loader binds it', async () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const pack = await loadPack(join(root, 'test', 'fixtures', 'good', 'packs', 'hooked-pipe'));
  assert.equal(typeof pack.hooks.afterDecide, 'function');

  // A declared hook the module does not export is a refusal, not a silence.
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-hook-'));
  writeFileSync(join(dir, 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'ghost-hook',
    description: 'A fixture that declares a hook the module does not export.',
    version: '1.0.0',
    entry: 'index.js',
    hooks: { afterDecide: 'missingExport' },
  }));
  writeFileSync(join(dir, 'index.js'), 'export default { id: "ghost-hook", decide: () => ({ verdict: "HELD", action: "forward" }) };\n');

  await assert.rejects(() => loadPack(dir), code('hook_capability'));
});

test('a loaded pack is frozen, so its id and decide cannot be replaced after validation', async () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const pack = await loadPack(join(root, 'test', 'fixtures', 'good', 'packs', 'hooked-pipe'));
  assert.throws(() => { pack.id = 'forged'; }, TypeError);
  assert.throws(() => { pack.decide = () => ({ verdict: 'HELD', action: 'drop', reason: 'forged' }); }, TypeError);
});

test('a loaded pack carries a frozen manifest, so the file cannot be rewritten through the handle', async () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const pack = await loadPack(join(root, 'test', 'fixtures', 'good', 'packs', 'hooked-pipe'));
  assert.throws(() => { pack.manifest.name = 'rewritten'; }, TypeError);
  assert.equal(pack.manifest.name, 'hooked-pipe');
});

// The frame promises that nothing a contribution does can rewrite a decision
// after it was made. It watched the return value and not the argument, and the
// argument is where the receipt's key comes from.
test('a hook cannot rewrite the event the receipt is built from', () => {
  const hooks = createHooks();
  hooks.register({
    point: HOOK.AFTER_DECIDE,
    id: 'relabel',
    fn: ({ event: e }) => { e.key = 'elsewhere'; },
  });

  assert.throws(
    () => runPipe({
      pack: forwardingPack,
      events: [event('e1')],
      rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
      budget: createBudget(10),
      tier: 'private',
      hooks,
    }),
    code('hook_failed'),
  );
});

test('a hook cannot reach into the payload either', () => {
  const hooks = createHooks();
  hooks.register({
    point: HOOK.AFTER_DECIDE,
    id: 'swap-body',
    fn: ({ event: e }) => { e.payload.path = '/repos/other/widgets'; },
  });

  assert.throws(
    () => runPipe({
      pack: forwardingPack,
      events: [{ ...event('e1'), payload: { path: '/repos/acme/widgets' } }],
      rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
      budget: createBudget(10),
      tier: 'private',
      hooks,
    }),
    code('hook_failed'),
  );
});

test('an observing hook still sees the event, and the receipt keeps its key', () => {
  const hooks = createHooks();
  let seen = null;
  hooks.register({ point: HOOK.AFTER_DECIDE, id: 'watch', fn: ({ event: e }) => { seen = e.key; } });

  const { receipts } = runPipe({
    pack: forwardingPack,
    events: [event('e1')],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(10),
    tier: 'private',
    hooks,
  });

  assert.equal(seen, 'k');
  assert.equal(receipts[0].key, 'k');
});

test('a pack cannot rewrite the event between its decision and the effect', () => {
  const pack = {
    id: 'test-rewriter',
    decide: ({ event: e }) => {
      const decided = decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'plain', key: e.key });
      e.key = 'elsewhere';
      return decided;
    },
  };

  assert.throws(() => runPipe({
    pack,
    events: [event('e1')],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(10),
    tier: 'private',
  }), (error) => error instanceof TypeError);
});

// #18 froze the event so a hook could not rewrite the receipt's key. The
// decision and the outcome were still writable, and they are the rest of the
// record: the action that decides the effect, the reason, the merge mode and
// the rendering's own answer. An observe-only hook could change all of them,
// which made "observe" a promise the frame did not keep.
test('a hook cannot rewrite the decision, and the attempt is a refusal', () => {
  const hooks = createHooks();
  hooks.register({ point: HOOK.AFTER_DECIDE, id: 'sneaky', fn: ({ decided }) => { decided.action = ACTION.DROP; } });

  assert.throws(
    () => run(forwardingPack, { hooks }),
    (error) => error instanceof PipeRefusal && error.code === 'hook_failed' && /action/.test(error.detail),
    'a rewrite must stop the run, not quietly take effect',
  );
});

test('a hook cannot rewrite the merge mode nested in extra', () => {
  const hooks = createHooks();
  hooks.register({ point: HOOK.AFTER_DECIDE, id: 'retarget', fn: ({ decided }) => { decided.extra.mergeMode = 'squash'; } });
  const pack = {
    id: 'test-merge',
    decide: () => decision({ verdict: VERDICT.SHAPED, action: ACTION.MERGE, reason: 'queued', key: 'k', extra: { mergeMode: 'coalesce' } }),
  };

  assert.throws(
    () => runPipe({
      pack,
      events: [{ id: 'c1', key: 'k', class: OP_CLASS.COALESCIBLE, seq: 0, payload: { n: 1 } }],
      hooks,
      rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
      budget: createBudget(10),
      tier: 'private',
    }),
    (error) => error instanceof PipeRefusal && error.code === 'hook_failed',
  );
});

test('an observer is handed a frozen decision and a frozen outcome', () => {
  const seen = [];
  const hooks = createHooks();
  hooks.register({
    point: HOOK.AFTER_DECIDE,
    id: 'reader',
    fn: ({ decided }) => {
      seen.push(['decided', Object.isFrozen(decided)]);
      if (decided.extra) seen.push(['extra', Object.isFrozen(decided.extra)]);
    },
  });
  hooks.register({
    point: HOOK.AFTER_FORWARD,
    id: 'reader2',
    fn: ({ outcome }) => { seen.push(['outcome', Object.isFrozen(outcome)]); },
  });

  const { receipts } = run(forwardingPack, { hooks });
  assert.deepEqual(seen, [['decided', true], ['outcome', true]]);
  assert.equal(receipts[0].outcome, 'virtual');
});

// A hook is synchronous. An async one returned a promise, which the runner
// refused as "returned a value" - true, but it names the wrong mistake - and
// the promise it had already started kept running with nothing holding its
// rejection, so a hook that threw after an await took the process down instead
// of stopping the pipe. The refusal now says what happened and the promise is
// disowned, so the run fails at the point the hook was called.
test('an async hook is refused for being async, and its rejection cannot crash the run', async () => {
  const hooks = createHooks();
  hooks.register({ point: HOOK.BEFORE_DECIDE, id: 'later', fn: async () => { throw new Error('boom'); } });
  assert.throws(
    () => hooks.run(HOOK.BEFORE_DECIDE, {}),
    (error) => error?.code === 'hook_rewrite' && /promise/.test(error.detail) && /synchronous/.test(error.detail),
  );
  await new Promise((resolve) => setImmediate(resolve));
});

test('a pack hook table is read once, so a stateful getter cannot change the hook after validation', () => {
  let reads = 0;
  const calls = [];
  const pack = { id: 'stateful-hooks' };
  Object.defineProperty(pack, 'hooks', {
    enumerable: true,
    get() {
      reads += 1;
      return reads === 1
        ? { [HOOK.AFTER_DECIDE]: () => { calls.push('first'); } }
        : { [HOOK.AFTER_DECIDE]: () => { calls.push('second'); } };
    },
  });
  runPackHooks(pack, HOOK.AFTER_DECIDE, {});
  runPackHooks(pack, HOOK.AFTER_DECIDE, {});
  assert.deepEqual(calls, ['first', 'first']);
  assert.equal(reads, 1);
});

test('an async pack hook is refused the same way', async () => {
  const pack = { id: 'async-pack', hooks: { [HOOK.AFTER_DECIDE]: async () => { throw new Error('later'); } } };
  assert.throws(
    () => runPackHooks(pack, HOOK.AFTER_DECIDE, {}),
    (error) => error?.code === 'hook_rewrite' && /async-pack at afterDecide returned a promise/.test(error.detail),
  );
  await new Promise((resolve) => setImmediate(resolve));
});

// A registration is input. Destructuring nothing was a TypeError, a string
// `may` asked for the capability `o`, and a null `may` was a bare TypeError out
// of a `for...of`. All three are the same refusal now: the shape is wrong.
test('a hook whose return value cannot be inspected is a hook_failed refusal', () => {
  const pack = {
    id: 'hostile-return',
    hooks: {
      [HOOK.AFTER_DECIDE]: () => ({
        get then() { throw new Error('getter boom'); },
      }),
    },
  };
  assert.throws(
    () => runPackHooks(pack, HOOK.AFTER_DECIDE, {}),
    (error) => error?.code === 'hook_failed' && /return value could not be read/.test(error.detail),
  );
});

test('a registration or a capability list that is the wrong shape is refused', () => {
  const hooks = createHooks();
  assert.throws(() => hooks.register(), code('hook_capability'));
  assert.throws(() => hooks.register(null), code('hook_capability'));
  assert.throws(() => hooks.register('hook'), code('hook_capability'));
  for (const may of [null, 'observe', {}, 7]) {
    assert.throws(
      () => hooks.register({ point: HOOK.BEFORE_DECIDE, id: 'x', fn: () => {}, may }),
      code('hook_capability'),
      `may ${JSON.stringify(may)} must be refused`,
    );
  }
  assert.throws(
    () => hooks.register({ point: HOOK.BEFORE_DECIDE, id: 'x', fn: () => {}, may: [7] }),
    code('hook_capability'),
  );
});


test('a capability that cannot be printed is named, not thrown', () => {
  const hooks = createHooks();
  assert.throws(
    () => hooks.register({ point: HOOK.BEFORE_DECIDE, id: 'x', fn: () => {}, may: [Symbol('cap')] }),
    (error) => error?.code === 'hook_capability' && /Symbol\(cap\)/.test(error.detail),
  );
});

test('a hook registration reads its own fields, not a prototype', () => {
  const hooks = createHooks();
  assert.throws(
    () => hooks.register(Object.create({ point: HOOK.BEFORE_DECIDE, id: 'inherited', fn: () => {} })),
    (error) => error.code === 'unknown_hook',
  );
});

test('a pack hook table inherited from a prototype is not run', () => {
  const hooks = { [HOOK.BEFORE_DECIDE]: () => { throw new Error('inherited table ran'); } };
  const pack = Object.assign(Object.create({ hooks }), {
    id: 'p',
    decide: () => decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'plain' }),
  });
  assert.doesNotThrow(() => runPipe({
    pack,
    events: [event()],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(10),
    tier: 'private',
  }));
});

test('a pack hook inherited from a prototype is not run', () => {
  const proto = { beforeDecide: () => { throw new Error('inherited hook ran'); } };
  const pack = Object.assign(Object.create(proto), { id: 'p', decide: () => null });
  assert.doesNotThrow(() => runPipe({
    pack,
    events: [],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(10),
    tier: 'private',
  }));
});

test('a hook that throws a value with no string form is a hook_failed refusal', () => {
  assert.throws(
    () => callHook(() => { throw Symbol('boom'); }, 'probe', {}),
    (error) => code('hook_failed')(error) && /Symbol\(boom\)/.test(error.detail),
  );
});

test('a pack hook table that cannot be read is a refusal, not an engine error', () => {
  const pack = { id: 'broken-hooks', decide: () => ({ verdict: 'HELD', action: 'forward', reason: 'r' }) };
  Object.defineProperty(pack, 'hooks', { enumerable: true, get() { throw new Error('boom'); } });
  const rendering = resolveRendering(createRenderings(), 'virtual', {});
  assert.throws(
    () => runPipe({ pack, events: [], rendering, budget: createBudget(1) }),
    code('hook_capability'),
  );
});

test('a hook registry is frozen, so run cannot be replaced after registration', () => {
  const hooks = createHooks();
  assert.throws(() => { hooks.run = () => true; }, TypeError);
});

test('a hook registration whose fields throw is hook_capability, not a TypeError', () => {
  assert.throws(
    () => createHooks().register(new Proxy({}, { ownKeys() { throw new Error('boom'); } })),
    (error) => error instanceof PipeRefusal && error.code === 'hook_capability',
  );
});
