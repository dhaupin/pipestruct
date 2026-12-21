import test from 'node:test';
import assert from 'node:assert/strict';

import thisRecord from '../adapters/this-record/index.js';
import githubRest from '../connectors/github-rest/index.js';
import { explainOperation, retryAfterOf } from '../connectors/github-rest/classify.js';
import { decision, receipt } from '../src/contract.mjs';
import { assertAgent } from '../src/agent.mjs';
import { createSubjectBudgets } from '../src/budget.mjs';
import { createResponseCache } from '../src/cache.mjs';
import { runPipe } from '../src/harness.mjs';
import { forbiddenIn, assertService } from '../src/layers.mjs';
import { createLedgerBudget } from '../src/ledger.mjs';
import { createInFlight, deferEvent, jitter, pace, squash } from '../src/levers.mjs';
import { loadPack } from '../src/packs.mjs';
import { PipeRefusal, readJsonFile, writeJsonFile } from '../src/refusals.mjs';
import { assertRecord, fanoutFor, originFor, receiptFor, recipeFor, recordsFor } from '../src/records.mjs';
import { createRegistry } from '../src/registry.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { LIFECYCLE, PHASE, createStage } from '../src/stages.mjs';
import { createTenants } from '../src/tenants.mjs';
import { assertRendering, widen } from '../src/tiers.mjs';
import { createTrace } from '../src/trace.mjs';
import { watchTraveler } from '../src/traveler.mjs';
import { runForeignWorker, runWorker } from '../src/worker.mjs';
import httpSrv from '../srv/http/index.js';
import { createTokenBucket } from '../services/token-bucket/index.js';

// Every door here takes an options object. A destructured parameter read
// before it is checked is a TypeError from the frame that exists to refuse,
// so each one is called with nothing and with the wrong thing.

const code = (expected) => (error) => error instanceof PipeRefusal && error.code === expected;

test('a decision built from nothing is an unknown verdict, not a stack', () => {
  assert.throws(() => decision(), code('unknown_verdict'));
  assert.throws(() => decision({}), code('unknown_verdict'));
  assert.throws(() => decision(null), code('bad_usage'));
});

test('a receipt names its pipe, its event and its decision before it reads them', () => {
  assert.throws(() => receipt(), code('bad_usage'));
  assert.throws(() => receipt(null), code('bad_usage'));
  assert.throws(() => receipt({ pipe: 'p' }), code('bad_event'));
  assert.throws(() => receipt({ pipe: 'p', event: { id: 'e' } }), code('bad_decision'));
});

test('a record payload, meta or ref that is null is a schema violation', () => {
  const base = {
    id: 'sha256:abc:receipt',
    kind: 'receipt',
    subject: 'p',
    producer: 'pipestruct',
    at: '2026-12-21T00:00:00.000Z',
    payload: { sha256: 'abc', mediaType: 'application/json', location: '/tmp/t.json' },
    meta: { action: 'forward', moved: 'abc', by: 'pipestruct' },
  };
  assert.equal(assertRecord(base), base);
  assert.throws(() => assertRecord({ ...base, payload: null }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...base, meta: null }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...base, refs: [null] }), code('schema_violation'));
});

test('a connector build needs an event and a base that is a URL', () => {
  assert.throws(() => githubRest.build(), code('bad_event'));
  assert.throws(
    () => githubRest.build({ event: { id: 'e', payload: {} }, base: 'not a url' }),
    code('bad_usage'),
  );
  assert.throws(() => githubRest.send(), code('unimplemented_transport'));
});

test('a rendering table, a file map and an event are checked before they are used', () => {
  assert.throws(() => createRenderings(null), code('bad_usage'));
  assert.throws(() => createRenderings({ files: null }), code('bad_usage'));
  assert.throws(() => resolveRendering(null, 'http'), code('unknown_rendering'));
  assert.throws(() => resolveRendering({}, 'virtual', null), code('bad_usage'));
  const renderings = createRenderings();
  assert.throws(() => renderings.virtual.send(null), code('bad_event'));
  assert.throws(() => renderings.file.send(null), code('bad_event'));
  assert.throws(() => renderings.srv.send(null), code('bad_event'));
});

test('an adapter needs a state, a record with kind and subject, and a namespace', () => {
  assert.throws(() => thisRecord.adapt(), code('unknown_tier'));
  assert.throws(() => thisRecord.adapt(null, { state: 'private', namespace: 'ns' }), code('bad_this_tree'));
  assert.throws(() => thisRecord.adapt({ id: 'x' }, { state: 'private', namespace: 'ns' }), code('bad_this_tree'));
  assert.throws(
    () => thisRecord.adapt({ id: 'x', kind: 'brain' }, { state: 'private', namespace: 'ns' }),
    code('bad_this_tree'),
  );
  assert.throws(
    () => thisRecord.adapt({ id: 'x', kind: 'brain', subject: 's' }, { state: 'private' }),
    code('bad_this_tree'),
  );
});

test('a classifier reads a null operation and a null response as no throttle', () => {
  assert.match(explainOperation(null), /^GET \//);
  assert.equal(retryAfterOf(null), null);
});

test('a stage and a step built from nothing refuse by name', () => {
  assert.throws(() => createStage(), code('unknown_stage'));
  assert.throws(() => createStage(null), code('bad_usage'));
  const stage = createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.BEFORE });
  assert.throws(() => stage.step(), code('unknown_stage'));
  assert.throws(() => stage.step(null), code('bad_usage'));
});

test('a trace, a ledger budget, a registry row and a traveler are checked at the door', () => {
  assert.throws(() => createTrace(), code('bad_usage'));
  assert.throws(() => createTrace(null), code('bad_usage'));
  assert.throws(() => createLedgerBudget(), code('bad_event'));
  assert.throws(() => createLedgerBudget(null), code('bad_usage'));
  assert.throws(() => createRegistry().provision(), code('bad_usage'));
  assert.throws(() => createRegistry().provision(null), code('bad_usage'));
  assert.throws(() => watchTraveler()(), code('traveler_missing'));
  assert.throws(() => watchTraveler(null), code('bad_usage'));
});

test('a pack is loaded from a directory, never from nothing', async () => {
  await assert.rejects(loadPack(), code('bad_manifest'));
  await assert.rejects(loadPack({}), code('bad_manifest'));
});

test('a pipe needs a pack with an id and a decision, and a list of events', () => {
  assert.throws(() => runPipe(), code('bad_usage'));
  assert.throws(() => runPipe(null), code('bad_usage'));
  assert.throws(() => runPipe({ pack: { id: 'p' } }), code('bad_usage'));
  assert.throws(
    () => runPipe({ pack: { id: 'p', decide: () => ({}) }, events: 'not a list' }),
    code('bad_event'),
  );
  assert.throws(
    () => runPipe({ pack: { id: 'p', decide: () => ({}) }, events: [], budget: null }),
    code('bad_usage'),
  );
});

test('a worker needs a directory, a command and a list of events', () => {
  assert.throws(() => runWorker(), code('bad_manifest'));
  assert.throws(() => runWorker(null), code('bad_usage'));
  assert.throws(() => runForeignWorker(), code('bad_usage'));
  assert.throws(() => runForeignWorker(null), code('bad_usage'));
  assert.throws(() => runForeignWorker({ id: 'w', command: [] }), code('bad_usage'));
  assert.throws(() => runForeignWorker({ id: 'w', command: ['node', {}] }), code('bad_usage'));
  assert.throws(() => runForeignWorker({ id: 'w', command: [''] }), code('bad_usage'));
  assert.throws(
    () => runForeignWorker({ id: 'w', command: ['node'], events: null }),
    code('bad_event'),
  );
});

test('a layer check and a service check refuse an empty declaration', () => {
  assert.throws(() => forbiddenIn(), code('unknown_layer'));
  assert.throws(() => forbiddenIn(null), code('bad_usage'));
  assert.throws(() => assertService(), code('service_unmanaged'));
  assert.throws(() => assertService(null), code('bad_usage'));
});

test('a serving frame refuses a port it cannot bind', () => {
  const registry = createRegistry();
  assert.throws(() => httpSrv.bind(), code('bad_usage'));
  assert.throws(() => httpSrv.bind(null), code('bad_usage'));
  assert.throws(() => httpSrv.bind({ registry, port: -1 }), code('bad_usage'));
  assert.throws(() => httpSrv.bind({ registry, port: 70000 }), code('bad_usage'));
  assert.throws(() => httpSrv.bind({ registry, host: '' }), code('bad_usage'));
});

test('a file door refuses a path that is not a non-empty string', () => {
  for (const bad of [undefined, null, true, 1, '', {}]) {
    assert.throws(() => readJsonFile(bad, 'bad_event'), code('bad_usage'));
    assert.throws(() => writeJsonFile(bad, {}), code('bad_usage'));
  }
});

test('the remaining options objects refuse a null rather than destructure it', () => {
  assert.throws(() => createSubjectBudgets(null), code('bad_usage'));
  assert.throws(() => createResponseCache(null), code('bad_usage'));
  assert.throws(() => createTenants(null), code('bad_usage'));
  assert.throws(() => createInFlight(null), code('bad_usage'));
  assert.throws(() => jitter(1, null), code('bad_usage'));
  assert.throws(() => squash([], null), code('bad_usage'));
  assert.throws(() => pace([], null), code('bad_usage'));
  assert.throws(() => deferEvent({ id: 'e' }, null), code('bad_usage'));
  assert.throws(() => widen('local', 'private', null), code('bad_usage'));
  assert.throws(() => assertRendering('private', 'virtual', null), code('bad_usage'));
  assert.throws(() => assertAgent({}, null), code('bad_usage'));
  assert.throws(() => receiptFor('trace.json', null), code('bad_usage'));
  assert.throws(() => recipeFor('packs', null), code('bad_usage'));
  assert.throws(() => originFor(null), code('bad_usage'));
  assert.throws(() => recordsFor(null), code('bad_usage'));
  assert.throws(() => fanoutFor(null), code('bad_usage'));
  assert.throws(() => createTokenBucket(null), code('bad_usage'));
});
