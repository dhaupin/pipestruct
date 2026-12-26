import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PERMISSION, createFabric } from '../src/fabric.mjs';
import { LAYER } from '../src/layers.mjs';
import { lintLayers } from '../src/layers.mjs';
import { lintPacks } from '../src/lint.mjs';
import { LIFECYCLE, PHASE, STAGES, STAGE_NAMES, assertStage, createStage, stageName } from '../src/stages.mjs';
import { PipeRefusal, refuse } from '../src/refusals.mjs';
import { runPipe } from '../src/harness.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { createBudget } from '../src/levers.mjs';
import { decision } from '../src/contract.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (expected) => (error) => error instanceof PipeRefusal && error.code === expected;

test('a stage reads a cast member once, so its permissions cannot pass as a list and change after the check', () => {
  let reads = 0;
  const member = {
    id: 'cast-once',
    layer: 'packs',
    groups: [],
    get permissions() {
      reads += 1;
      return reads === 1 ? [PERMISSION.OBSERVE, PERMISSION.DECIDE] : null;
    },
    objects: [],
    may: () => true,
    assert: () => true,
  };
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.BEFORE, traveler: member });
  assert.deepEqual(stage.travelers[0].permissions, [PERMISSION.OBSERVE, PERMISSION.DECIDE]);
  assert.equal(reads, 1);
});

test('nine stages, and an after may never decide', () => {
  assert.equal(STAGE_NAMES.length, 9);
  for (const name of STAGE_NAMES) {
    if (name.endsWith('/after')) {
      assert.deepEqual(STAGES[name], [PERMISSION.OBSERVE], `${name} can decide`);
    } else {
      assert.ok(STAGES[name].includes(PERMISSION.DECIDE), `${name} cannot stop`);
    }
  }
});

test('a lifecycle or phase outside the nine is refused', () => {
  assert.throws(() => createStage({ lifecycle: 'deploy', phase: PHASE.BEFORE }), code('unknown_stage'));
  assert.throws(() => createStage({ lifecycle: LIFECYCLE.CI, phase: 'later' }), code('unknown_stage'));
});

test('an async step is refused for being async, and its rejection is disowned', async () => {
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.BEFORE });
  assert.throws(
    () => stage.step({ id: 'later', fn: async () => { throw new Error('boom'); } }),
    (error) => error?.code === 'stage_rewrite' && /promise/.test(error.detail),
  );
  await new Promise((resolve) => setImmediate(resolve));
});

test('a stage receipt is sealed, so a caller cannot rewrite what the stage recorded', () => {
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.AFTER });
  stage.step({ id: 'one', fn: () => {} });
  const done = stage.done();
  assert.throws(() => { done.receipts.push({ stage: 'ci/after', step: 'fake', ok: true }); }, TypeError);
  assert.throws(() => { done.receipts[0].ok = false; }, TypeError);
  assert.throws(() => { done.ok = false; }, TypeError);
  assert.throws(() => { done.steps.push('fake'); }, TypeError);
  assert.deepEqual(stage.receipts().map((receipt) => receipt.step), ['one']);
});

test('a narrowed traveler copies the groups and objects it advertises', () => {
  const member = {
    id: 'member',
    layer: LAYER.PACKS,
    groups: ['granted'],
    permissions: [PERMISSION.OBSERVE],
    objects: ['pipe:p'],
    may: () => true,
    assert: () => true,
  };
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.AFTER, travelers: [member] });
  member.groups.push('later');
  member.objects.push('secret:s');
  assert.deepEqual(stage.travelers[0].groups, ['granted']);
  assert.deepEqual(stage.travelers[0].objects, ['pipe:p']);
});

test('steps run in order and the receipts record each one', () => {
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.BEFORE });
  const seen = [];
  stage.step({ id: 'first', fn: () => { seen.push('first'); } });
  stage.step({ id: 'second', fn: () => { seen.push('second'); } });

  const done = stage.done();
  assert.deepEqual(seen, ['first', 'second']);
  assert.deepEqual(done.receipts.map((r) => [r.step, r.ok]), [['first', true], ['second', true]]);
  assert.equal(done.gate, true);
});

test('a step that refuses stops the stage and names the step and the reason', () => {
  const stage = createStage({ lifecycle: LIFECYCLE.PUBLISH, phase: PHASE.BEFORE });
  stage.step({ id: 'layers', fn: () => {} });
  assert.throws(
    () => stage.step({ id: 'secrets', fn: () => refuse('secret_in_payload', 'packs/x: github_token at payload.token') }),
    (error) => code('stage_refused')(error) && /secrets/.test(error.message) && /secret_in_payload/.test(error.message),
  );
  assert.deepEqual(stage.receipts().map((r) => [r.step, r.ok]), [['layers', true], ['secrets', false]]);
});

test('a step that returns a value is refused, the same rule as a hook', () => {
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.AFTER });
  assert.throws(() => stage.step({ id: 'sneaky', fn: () => ({ ok: false }) }), code('stage_rewrite'));
});

test('a step that throws something else is a stage refusal, not a crash', () => {
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.DURING });
  assert.throws(() => stage.step({ id: 'broken', fn: () => { throw new TypeError('boom'); } }), code('stage_refused'));
});

test('a step that throws a value with no string form is still a stage refusal', () => {
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.DURING });
  assert.throws(
    () => stage.step({ id: 'symbol', fn: () => { throw Symbol('boom'); } }),
    (error) => code('stage_refused')(error) && /Symbol\(boom\)/.test(error.detail),
  );
});

test('a required step that never ran is a refusal, not a pass', () => {
  const stage = createStage({ lifecycle: LIFECYCLE.PUBLISH, phase: PHASE.BEFORE, require: ['layers', 'packs'] });
  stage.step({ id: 'layers', fn: () => {} });
  assert.throws(() => stage.done(), (error) => code('stage_incomplete')(error) && /packs/.test(error.message));
});

test('a step id may not run twice', () => {
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.BEFORE });
  stage.step({ id: 'once', fn: () => {} });
  assert.throws(() => stage.step({ id: 'once', fn: () => {} }), code('duplicate_object'));
});

test('under a registry, a gate stage needs decide and a witness stage does not', () => {
  const fabric = createFabric();
  fabric.object({ kind: 'stage', id: 'ci/after' });
  fabric.object({ kind: 'stage', id: 'publish/before' });
  fabric.group({ id: 'watch', permissions: ['observe'], objects: ['stage:ci/after'] });
  fabric.group({ id: 'gate', permissions: ['observe', 'decide'], objects: ['stage:publish/before'] });

  const watcher = fabric.init({ id: 'w', layer: LAYER.PACKS, groups: ['watch'] });
  const decider = fabric.init({ id: 'd', layer: LAYER.PACKS, groups: ['gate'] });

  // A witness stage is happy with observe alone.
  assert.equal(createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.AFTER, fabric, traveler: watcher }).gate, false);
  // A gate stage is not, because a gate that cannot refuse is a formality.
  assert.throws(
    () => createStage({ lifecycle: LIFECYCLE.PUBLISH, phase: PHASE.BEFORE, fabric, traveler: watcher }),
    code('not_granted'),
  );
  assert.equal(createStage({ lifecycle: LIFECYCLE.PUBLISH, phase: PHASE.BEFORE, fabric, traveler: decider }).gate, true);
});

test('the repo passes its own publish gate, which is the gate the repo publishes through', () => {
  const stage = createStage({
    lifecycle: LIFECYCLE.PUBLISH,
    phase: PHASE.BEFORE,
    require: ['layers', 'packs'],
  });

  stage.step({
    id: 'layers',
    fn: () => {
      const result = lintLayers(root);
      if (!result.ok) refuse('layer_capability', JSON.stringify(result.findings));
    },
  });
  stage.step({
    id: 'packs',
    fn: () => {
      const result = lintPacks(join(root, 'packs'));
      if (!result.ok) refuse('bad_pack', JSON.stringify(result.refusals));
    },
  });

  const done = stage.done();
  assert.equal(done.ok, true);
  assert.deepEqual(done.steps, ['layers', 'packs']);
});

test('a coreforge-shaped request is gated before, during and after without changing hands', () => {
  const fabric = createFabric();
  fabric.object({ kind: 'repo', id: 'dhaupin/coreforge' });
  fabric.object({ kind: 'secret', id: 'coreforge-token' });
  fabric.object({ kind: 'stage', id: 'request/before' });
  fabric.object({ kind: 'stage', id: 'request/after' });
  fabric.group({
    id: 'coreforge-read',
    permissions: ['observe', 'dial'],
    objects: ['repo:dhaupin/coreforge', 'stage:request/before', 'stage:request/after'],
  });
  fabric.group({
    id: 'coreforge-decide',
    permissions: ['observe', 'decide'],
    objects: ['stage:request/before', 'stage:request/after'],
  });
  const connector = fabric.init({ id: 'coreforge-connector', layer: LAYER.CONNECTORS, groups: ['coreforge-read'] });
  const packTraveler = fabric.init({ id: 'coreforge-pack', layer: LAYER.PACKS, groups: ['coreforge-decide'] });

  // Before: may refuse the request outright.
  const before = createStage({
    lifecycle: LIFECYCLE.REQUEST,
    phase: PHASE.BEFORE,
    fabric,
    travelers: [packTraveler, connector],
  });
  // assert returns true, and a step may not return anything, so the call is
  // wrapped: even a truthy return is how a rewrite starts.
  before.step({ id: 'scope', fn: () => { connector.assert(PERMISSION.DIAL, 'repo:dhaupin/coreforge'); } });
  before.step({ id: 'secret-scope', fn: () => {
    // The token is a different object and was never granted, so a request that
    // reaches for it stops here rather than at the network.
    if (connector.may(PERMISSION.DIAL, 'secret:coreforge-token')) refuse('not_granted', 'unreachable');
  } });
  assert.equal(before.done().ok, true);

  // During: the call is made, and the traveller still cannot see the token.
  assert.equal(connector.may(PERMISSION.DIAL, 'repo:dhaupin/coreforge'), true);
  assert.equal(connector.may(PERMISSION.DIAL, 'secret:coreforge-token'), false);

  // After: a witness, and it cannot decide anything about what already happened.
  const after = createStage({
    lifecycle: LIFECYCLE.REQUEST,
    phase: PHASE.AFTER,
    fabric,
    travelers: [packTraveler, connector],
  });
  assert.deepEqual(STAGES['request/after'], [PERMISSION.OBSERVE]);
  assert.throws(() => after.step({ id: 'rewrite', fn: () => ({ ok: true }) }), code('stage_rewrite'));
});

// The matrix is the rule, so the rule is a test rather than a table someone
// edits. A `before` that dials has already acted and has nothing left to
// refuse; an `after` that decides can rewrite what already happened.
test('the nine stages hold the phase rule: before decides, during acts, after observes', () => {
  assert.equal(STAGE_NAMES.length, 9);
  for (const lifecycle of Object.values(LIFECYCLE)) {
    for (const phase of Object.values(PHASE)) {
      const name = `${lifecycle}/${phase}`;
      const may = STAGES[name];
      assert.ok(may.includes(PERMISSION.OBSERVE), `${name} must observe`);

      if (phase === PHASE.BEFORE) {
        assert.ok(may.includes(PERMISSION.DECIDE), `${name} is a gate, so it must decide`);
        assert.ok(!may.includes(PERMISSION.DIAL), `${name} must not dial: a gate that acted cannot refuse`);
      }
      if (phase === PHASE.DURING) {
        assert.ok(may.includes(PERMISSION.DIAL), `${name} is where the call happens`);
      }
      if (phase === PHASE.AFTER) {
        assert.deepEqual([...may], [PERMISSION.OBSERVE], `${name} is a witness and nothing else`);
      }
    }
  }
});

test('a before stage cannot dial even when its cast is allowed to', () => {
  const fabric = createFabric();
  fabric.object({ kind: 'repo', id: 'acme/one' });
  fabric.object({ kind: 'stage', id: 'request/before' });
  fabric.group({ id: 'reader', permissions: ['observe', 'dial'], objects: ['repo:acme/one', 'stage:request/before'] });
  fabric.group({ id: 'gate', permissions: ['observe', 'decide'], objects: ['stage:request/before'] });
  const connector = fabric.init({ id: 'c1', layer: LAYER.CONNECTORS, groups: ['reader'] });
  const pipe = fabric.init({ id: 'p1', layer: LAYER.PACKS, groups: ['gate'] });

  // The cast can dial and can decide. The stage it runs in can only decide, so
  // the dial stays in `during` where the call is the point.
  assert.equal(connector.may(PERMISSION.DIAL, 'repo:acme/one'), true);
  const before = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.BEFORE, fabric, travelers: [pipe, connector] });
  assert.deepEqual(before.done().may, [PERMISSION.OBSERVE, PERMISSION.DECIDE]);
});

// --- the matrix bites where the acting happens -------------------------------
//
// The permission table was a declaration: a stage said what a phase may do, and
// a step could still reach the traveler it was built with and dial from an
// `after`. The narrowing is what makes the table a rule.

const cast = (name = 'request/during') => {
  const fabric = createFabric();
  const target = `stage:${name}`;
  fabric.object({ kind: 'stage', id: name });
  fabric.group({ id: 'deciders', permissions: ['observe', 'decide'], objects: [target] });
  fabric.group({ id: 'dialers', permissions: ['observe', 'dial'], objects: [target] });
  const decider = fabric.init({ id: 'decider', layer: LAYER.PACKS, groups: ['deciders'] });
  const dialer = fabric.init({ id: 'dialer', layer: LAYER.CONNECTORS, groups: ['dialers'] });
  return { fabric, decider, dialer, target };
};

test('an after stage cannot dial even when its traveler holds dial', () => {
  const { fabric, decider, dialer, target } = cast('request/after');
  const stage = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.AFTER, fabric, travelers: [decider, dialer] });
  assert.throws(() => stage.traveler.assert(PERMISSION.DIAL, target), code('stage_refused'));
  assert.equal(stage.travelers[1].may(PERMISSION.DIAL, target), false, 'may() answers the matrix, not the grant');
  assert.equal(stage.travelers[1].permissions.includes(PERMISSION.DIAL), false, 'the narrowed traveler does not claim dial');
});

test('a before stage decides and does not act; a during stage does both', () => {
  const beforeCast = cast('request/before');
  const before = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.BEFORE, fabric: beforeCast.fabric, travelers: [beforeCast.decider, beforeCast.dialer] });
  assert.equal(before.travelers[0].assert(PERMISSION.DECIDE, beforeCast.target), true);
  assert.throws(() => before.travelers[1].assert(PERMISSION.DIAL, beforeCast.target), code('stage_refused'));

  const duringCast = cast('request/during');
  const during = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.DURING, fabric: duringCast.fabric, travelers: [duringCast.decider, duringCast.dialer] });
  assert.equal(during.travelers[0].assert(PERMISSION.DECIDE, duringCast.target), true);
  assert.equal(during.travelers[1].assert(PERMISSION.DIAL, duringCast.target), true, 'during may act');
});

test('a step is handed the narrowed traveler, not the one it was built with', () => {
  const { fabric, dialer } = cast('ci/after');
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.AFTER, fabric, travelers: [dialer] });
  let held = null;
  stage.step({ id: 'look', fn: ({ traveler }) => { held = traveler.permissions; } });
  assert.deepEqual(held, [PERMISSION.OBSERVE]);
});

test('a pipe runs in a request stage, and request/after is refused by name', () => {
  const pack = {
    id: 'stage-demo',
    decide: () => decision({ verdict: 'BOUNDED', action: 'forward', reason: 'serial is paced' }),
  };
  const events = [{ id: 'e1', class: 'serial', seq: 0, payload: {} }];
  const rendering = resolveRendering(createRenderings(), 'virtual', {});
  const budget = () => createBudget(2);

  const ciBefore = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.BEFORE });
  assert.throws(() => runPipe({ pack, events, rendering, budget: budget(), stage: ciBefore }), code('unknown_stage'));

  const after = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.AFTER });
  assert.throws(() => runPipe({ pack, events, rendering, budget: budget(), stage: after }), code('stage_refused'));

  const during = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.DURING });
  const result = runPipe({ pack, events, rendering, budget: budget(), stage: during });
  assert.equal(result.receipts.length, events.length);
});


test('a before stage cannot dial through the pipe even when the rendering dials', () => {
  const pack = { id: 'stage-dial', decide: () => decision({ verdict: 'BOUNDED', action: 'forward', reason: 'serial is paced' }) };
  const events = [{ id: 'e1', class: 'serial', seq: 0, payload: {} }];
  let dialled = 0;
  const rendering = { name: 'http', dials: true, send: () => { dialled += 1; return { status: 200 }; } };
  const before = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.BEFORE });

  assert.throws(
    () => runPipe({ pack, events, rendering, budget: createBudget(2), stage: before }),
    code('stage_refused'),
    'a before stage refuses a dialing rendering',
  );
  assert.equal(dialled, 0, 'the refusal happened before the rendering was called');
});

test('a stage narrowed traveler is the one the pipe names, not a caller override', () => {
  const fabric = createFabric();
  fabric.object({ kind: 'pipe', id: 'stage-demo' });
  fabric.object({ kind: 'stage', id: 'request/before' });
  fabric.group({ id: 'gate', permissions: ['observe', 'decide'], objects: ['pipe:stage-demo', 'stage:request/before'] });
  const stageTraveler = fabric.init({ id: 'stage-t', layer: LAYER.PACKS, groups: ['gate'] });
  const callerTraveler = fabric.init({ id: 'caller-t', layer: LAYER.PACKS, groups: ['gate'] });
  const stage = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.BEFORE, fabric, traveler: stageTraveler });
  const pack = { id: 'stage-demo', decide: () => decision({ verdict: 'HELD', action: 'forward', reason: 'clean' }) };
  const rendering = resolveRendering(createRenderings(), 'virtual', {});
  const result = runPipe({
    pack,
    events: [{ id: 'e1', class: 'serial', seq: 0, payload: {} }],
    rendering,
    budget: createBudget(2),
    fabric,
    stage,
    traveler: callerTraveler,
  });
  assert.equal(result.receipts[0].attribution.consumer, 'stage-t', 'the stage authority wins');
});

test('a stage name is printed rather than interpolated', () => {
  assert.equal(stageName(LIFECYCLE.CI, PHASE.BEFORE), 'ci/before');
  assert.equal(typeof stageName(Symbol('ci'), PHASE.BEFORE), 'string');
  assert.throws(() => assertStage(Symbol('ci'), PHASE.BEFORE), code('unknown_stage'));
  assert.throws(() => assertStage(LIFECYCLE.CI, Symbol('before')), code('unknown_stage'));
});
