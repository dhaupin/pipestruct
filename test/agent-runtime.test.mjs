import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertAgent,
  agentFromFile,
  assertProvider,
  assertStageAllowed,
  budgetsFor,
} from '../src/agent.mjs';
import { createClassifier } from '../src/classify.mjs';
import { githubRest } from '../classifiers/github-rest.mjs';
import { openaiAgents } from '../classifiers/openai.mjs';
import { LIFECYCLE, PHASE, createStage } from '../src/stages.mjs';
import { runPipe } from '../src/harness.mjs';
import { planWrites, sendPlan } from '../connectors/github-rest/gate.js';
import { decision } from '../src/contract.mjs';
import { createBudget } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { isRefusal } from '../src/refusals.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gatekeeper = () => agentFromFile(join(root, 'agents/pipestruct-gatekeeper.md'));
const code = (expected) => (error) => isRefusal(error) && error.code === expected;

// The definition is load-bearing: every field in the gate block is read by
// something that refuses. A boilerplate nobody enforces is a comment.

test('an agent\'s gate budget becomes the table its calls spend from', () => {
  const budgets = budgetsFor(gatekeeper());
  assert.equal(budgets.limit, 5000);
  assert.equal(budgets.windowMs, 3_600_000);
  assert.equal(budgets.peek({ kind: 'token', value: 'ghp_1' }).remaining, 5000);
});

test('an agent with no gate has no budget, and asking for one is a refusal', () => {
  assert.throws(() => budgetsFor({ name: 'unbudgeted', gate: null }), code('bad_manifest'));
});

test('a budget table refuses a null options object and a maxSubjects that is not a positive integer', () => {
  const agent = gatekeeper();
  assert.throws(() => budgetsFor(agent, null), code('bad_usage'));
  assert.throws(() => budgetsFor(agent, { maxSubjects: 0 }), code('bad_usage'));
  assert.throws(() => budgetsFor(agent, { maxSubjects: '4' }), code('bad_usage'));
});

test('a budget table reads own options and a non-printable value is a refusal', () => {
  const agent = gatekeeper();
  assert.throws(() => budgetsFor(agent, { maxSubjects: 1n }), code('bad_usage'));
  assert.doesNotThrow(() => budgetsFor(agent, Object.create({ maxSubjects: 0 })), 'an inherited cap is not the caller\'s');
  assert.throws(
    () => assertAgent({ name: 'x', description: 'd', tools: ['file_editor'], model: 1n }),
    code('bad_manifest'),
  );
});

test('a stage the agent did not declare is refused by name', () => {
  const agent = gatekeeper();
  assert.equal(assertStageAllowed(agent, 'request/during'), true);
  assert.throws(() => assertStageAllowed(agent, 'ci/after'), (error) => code('stage_refused')(error) && /ci\/after/.test(error.detail));
});

test('a gate the runtime cannot read is refused, not treated as no gate', () => {
  assert.throws(() => assertStageAllowed({ name: 'x', gate: 'nope' }, 'request/during'), code('bad_manifest'));
  assert.throws(() => assertStageAllowed({ name: 'x', gate: { stages: 'request/during' } }, 'request/during'), code('bad_manifest'));
  assert.throws(() => assertStageAllowed({ name: 'x', gate: { stages: [Symbol('stage')] } }, 'request/during'), code('stage_refused'));
  assert.throws(() => assertStageAllowed({ name: Symbol('agent'), gate: { stages: ['ci/before'] } }, 'ci/after'), code('stage_refused'));
  assert.throws(() => assertStageAllowed({ name: 'x', gate: { stages: ['ci/before'] } }, Symbol('stage')), code('stage_refused'));
  assert.throws(() => assertProvider({ name: 'x', gate: 'nope' }, githubRest), code('bad_manifest'));
  assert.throws(() => assertProvider({ name: 'x', gate: { provider: 7 } }, githubRest), code('bad_manifest'));
  assert.equal(assertStageAllowed({ name: 'x', gate: { provider: 'github-rest' } }, 'request/during'), true, 'no stages is a choice');
  assert.equal(assertProvider({ name: 'x', gate: { stages: ['request/during'] } }, githubRest), true, 'no provider is a choice');
});

test('the gate names one provider, and a different classifier is refused', () => {
  const agent = gatekeeper();
  assert.equal(assertProvider(agent, githubRest), true);
  assert.throws(() => assertProvider(agent, openaiAgents), (error) => code('bad_manifest')(error) && /openai-agents/.test(error.detail));
});

test('runPipe holds the agent to its declared stages', () => {
  const pack = { id: 'agent-demo', decide: () => decision({ verdict: 'BOUNDED', action: 'forward', reason: 'paced' }) };
  const events = [{ id: 'e1', class: 'serial', seq: 0, payload: {} }];
  const rendering = resolveRendering(createRenderings(), 'virtual', {});

  const declared = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.DURING });
  assert.ok(runPipe({ pack, events, rendering, budget: createBudget(2), stage: declared, agent: gatekeeper() }));

  // A request stage the agent did not declare is the agent's refusal; a stage
  // outside the request lifecycle is the pipe's own, and it comes first.
  const narrow = assertAgent({
    name: 'narrow',
    description: 'acts only during a request',
    tools: ['terminal'],
    gate: { provider: 'github-rest', subject: 'token', stages: ['request/during'] },
  });
  const before = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.BEFORE });
  assert.throws(
    () => runPipe({ pack, events, rendering, budget: createBudget(2), stage: before, agent: narrow }),
    code('stage_refused'),
  );

  const wrongLifecycle = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.AFTER });
  assert.throws(
    () => runPipe({ pack, events, rendering, budget: createBudget(2), stage: wrongLifecycle, agent: gatekeeper() }),
    code('unknown_stage'),
  );
});

test('an agent-defined budget defers the call it cannot afford, through the real gate', async () => {
  const agent = gatekeeper();
  const small = budgetsFor(agent, { maxSubjects: 4 });
  // Spend the whole hour's allowance in one go, then ask for one more call.
  assert.equal(small.spend({ kind: 'token', value: 'ghp_1' }, 5000), true);
  assert.equal(small.spend({ kind: 'token', value: 'ghp_1' }, 1), false);

  const plan = planWrites([{ id: 'a', method: 'POST', path: '/repos/o/r/issues' }], { classifier: githubRest });
  const sent = [];
  const result = await sendPlan(plan, (call) => { sent.push(call.id); return { status: 201 }; }, {
    budgets: small,
    subject: { kind: 'token', value: 'ghp_1' },
  });
  assert.equal(sent.length, 0);
  assert.equal(result.deferred.length, 1);
  assert.equal(result.deferred[0].reason, 'budget');
});

test('an agent with no stages declared is not constrained, which is a choice the file makes', () => {
  const unbounded = { name: 'free', gate: { provider: 'x', subject: 'token', stages: null } };
  assert.equal(assertStageAllowed(unbounded, 'publish/after'), true);
  const noGate = { name: 'free', gate: null };
  assert.equal(assertStageAllowed(noGate, 'publish/after'), true);
});

test('an agent refusal names an unprintable agent or classifier without throwing', () => {
  assert.throws(
    () => budgetsFor({ name: Symbol('agent'), gate: null }),
    (error) => code('bad_manifest')(error) && /Symbol\(agent\)/.test(error.detail),
  );
  assert.throws(
    () => assertProvider({ name: Symbol('agent'), gate: { provider: 'github-rest' } }, { id: Symbol('classifier') }),
    (error) => code('bad_manifest')(error) && /Symbol\(classifier\)/.test(error.detail),
  );
});

test('an agent definition or gate whose fields throw is bad_manifest, not a TypeError', () => {
  assert.throws(
    () => assertAgent(new Proxy({}, { ownKeys() { throw new Error('boom'); } })),
    (error) => error?.code === 'bad_manifest',
  );
  assert.throws(
    () => assertAgent({
      name: 'once',
      description: 'a definition',
      tools: ['terminal'],
      gate: new Proxy({}, { ownKeys() { throw new Error('boom'); } }),
    }),
    (error) => error?.code === 'bad_manifest',
  );
});

test('an agent gate budget or stages read that throws is bad_manifest', () => {
  assert.throws(
    () => budgetsFor({ name: 'a', get gate() { throw new Error('boom'); } }),
    (error) => error?.code === 'bad_manifest',
  );
  assert.throws(
    () => budgetsFor({ name: 'a', gate: { budget: { get limit() { throw new Error('boom'); } } } }),
    (error) => error?.code === 'bad_manifest',
  );
  assert.throws(
    () => assertStageAllowed({ name: 'a', get gate() { throw new Error('boom'); } }, 'request/before'),
    (error) => error?.code === 'bad_manifest',
  );
});
