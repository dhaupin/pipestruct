import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import thisRecord from '../adapters/this-record/index.js';
import githubRest from '../connectors/github-rest/index.js';
import { planWrites, sendPlan, sendReads } from '../connectors/github-rest/gate.js';
import { explainOperation, retryAfterOf } from '../connectors/github-rest/classify.js';
import { decision, receipt } from '../src/contract.mjs';
import { assertAgent, windowMs } from '../src/agent.mjs';
import { createSubjectBudgets, subjectKey } from '../src/budget.mjs';
import { createResponseCache } from '../src/cache.mjs';
import { runPipe } from '../src/harness.mjs';
import { forbiddenIn, assertService } from '../src/layers.mjs';
import { createLedgerBudget } from '../src/ledger.mjs';
import { coalesce, createInFlight, deferEvent, expire, jitter, orderPerKey, pace, squash } from '../src/levers.mjs';
import { loadPack } from '../src/packs.mjs';
import { PipeRefusal, payloadJson, readJsonFile, writeBytesFile, writeJsonFile } from '../src/refusals.mjs';
import { assertRecord, fanoutFor, originFor, receiptFor, recipeFor, recordsFor } from '../src/records.mjs';
import { createRegistry } from '../src/registry.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { LIFECYCLE, PHASE, createStage } from '../src/stages.mjs';
import { createTenants } from '../src/tenants.mjs';
import { assertRendering, assertTier, widen } from '../src/tiers.mjs';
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
  assert.equal(assertRecord(base).kind, 'receipt');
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
  assert.throws(() => resolveRendering(createRenderings(), '__proto__'), code('unknown_rendering'));
  assert.throws(() => resolveRendering(createRenderings(), 'constructor'), code('unknown_rendering'));
  assert.throws(() => resolveRendering([], 'length'), code('unknown_rendering'));
  assert.throws(() => resolveRendering(createRenderings(), 'file', { tier: 'private' }).send({ payload: { v: 1 } }), code('bad_event'));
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
  assert.throws(() => createStage(Object.create({ lifecycle: LIFECYCLE.CI, phase: PHASE.BEFORE })), code('unknown_stage'));
  assert.throws(() => createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.BEFORE, travelers: null }), code('bad_usage'));
  assert.throws(() => createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.BEFORE, require: 'x' }), code('bad_usage'));
  assert.throws(() => createStage({ lifecycle: LIFECYCLE.CI, phase: PHASE.BEFORE, traveler: { id: 'x' } }), code('unknown_traveler'));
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
  assert.throws(() => watchTraveler(), code('unknown_traveler'));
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

test('a pipe checks the collaborators it is handed, not just its pack and events', () => {
  const pack = { id: 'p', decide: () => ({ verdict: 'HELD', action: 'forward', reason: 'r' }) };
  const rendering = resolveRendering(createRenderings(), 'virtual', { tier: 'private' });
  const base = { pack, events: [], rendering };
  assert.throws(() => runPipe({ ...base, rendering: null }), code('bad_usage'));
  assert.throws(() => runPipe({ ...base, rendering: {} }), code('bad_usage'));
  assert.throws(() => runPipe({ ...base, decider: 'nope' }), code('bad_usage'));
  assert.throws(() => runPipe({ ...base, hooks: {} }), code('bad_usage'));
  assert.throws(() => runPipe({ ...base, trace: {} }), code('bad_usage'));
  assert.throws(() => runPipe({ ...base, pace: {} }), code('bad_usage'));
  assert.throws(() => runPipe({ ...base, guard: 'nope' }), code('bad_usage'));
  assert.throws(() => runPipe({ ...base, fabric: [] }), code('bad_usage'));
  assert.throws(() => runPipe({ ...base, traveler: { id: 5 } }), code('unknown_traveler'));
  assert.throws(() => runPipe({ ...base, traveler: { id: 't' }, fabric: {} }), code('unknown_traveler'));
  assert.throws(() => runPipe({ ...base, stage: { ...createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.BEFORE }), traveler: { id: 5 } } }), code('unknown_traveler'));
  assert.throws(() => runPipe({ ...base, agent: 'nope' }), code('bad_manifest'));
  assert.throws(() => runPipe({ ...base, tier: 'nowhere' }), code('unknown_tier'));
  assert.throws(() => runPipe({ ...base, at: '0' }), code('bad_usage'));
  assert.throws(() => runPipe({ ...base, mode: 'audit-please' }), code('bad_usage'));
  assert.throws(() => runPipe({ ...base, events: [{ id: 'e1', class: 'read' }], rendering: { dials: false, send: () => null } }), code('bad_event'));
  assert.throws(
    () => runPipe({ ...base, events: [{ id: 'e1', class: 'read' }], rendering: { name: Symbol('bad'), dials: false, send: () => null } }),
    code('bad_event'),
  );
  assert.throws(() => payloadJson({}, null), code('bad_usage'));
  assert.throws(() => payloadJson(() => {}), code('bad_event'), 'a function is not a payload');
  assert.throws(() => payloadJson(Symbol('x')), code('bad_event'), 'a symbol is not a payload');
  assert.throws(() => payloadJson({ toJSON: () => undefined }), code('bad_event'), 'a toJSON that returns nothing is not a payload');
  assert.throws(() => writeJsonFile('/dev/null', undefined), code('bad_usage'));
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

test('an output path that is not a regular file is refused, not opened', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-write-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fifo = join(dir, 'out.fifo');
  const made = spawnSync('mkfifo', [fifo]);
  if (made.status !== 0) {
    t.skip('mkfifo is not available');
    return;
  }
  const program = `import { writeBytesFile } from ${JSON.stringify(new URL('../src/refusals.mjs', import.meta.url).href)};
try { writeBytesFile(${JSON.stringify(fifo)}, 'x'); } catch (error) { process.exit(error.code === 'bad_usage' ? 0 : 3); }
process.exit(4);`;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', program], { timeout: 3000, encoding: 'utf8' });
  assert.equal(result.status, 0, `${result.status} ${result.stderr}`);

  const regular = join(dir, 'out.json');
  writeBytesFile(regular, 'ok');
  assert.equal(readFileSync(regular, 'utf8'), 'ok');
});

test('a write does not follow a symlink and truncate the file it names', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-link-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, 'target.txt');
  const link = join(dir, 'link.txt');
  writeFileSync(target, 'keep me');
  symlinkSync(target, link);
  assert.throws(() => writeBytesFile(link, 'replacement'), code('bad_usage'));
  assert.equal(readFileSync(target, 'utf8'), 'keep me', 'the link target was not truncated');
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
  assert.throws(() => coalesce(null), code('bad_event'));
  assert.throws(() => coalesce([null]), code('bad_event'));
  assert.throws(() => expire(null, 0), code('bad_event'));
  assert.throws(() => expire([], 'now'), code('bad_event'));
  assert.throws(() => expire([{ id: 'no-deadline' }], 10), code('bad_event'));
  assert.throws(() => expire([{ id: 'symbol-deadline', expiresAt: Symbol('later') }], 10), code('bad_event'));
  assert.throws(() => orderPerKey(null), code('bad_event'));
  assert.throws(() => orderPerKey([{ id: 'no-seq', key: 'k' }]), code('bad_event'));
  assert.throws(() => orderPerKey([{ id: 'symbol-seq', key: 'k', seq: Symbol('n') }]), code('bad_event'));
  assert.throws(() => pace([], { intervalMs: 'soon' }), code('bad_event'));
  assert.throws(() => deferEvent(null, { maxAgeMs: 1 }), code('bad_event'));
  assert.throws(() => deferEvent({ id: 'e' }, { at: 'now', maxAgeMs: 1 }), code('bad_event'));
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

test('a connector door refuses a null options object and names a value it cannot print', async () => {
  assert.throws(() => planWrites([], null), code('bad_usage'));
  assert.throws(() => planWrites([], { intervalMs: Symbol('interval') }), code('bad_event'));
  assert.throws(() => planWrites([], { classifier: null }), code('bad_event'));
  await assert.rejects(sendPlan({ calls: [] }, () => ({}), null), code('bad_usage'));
  await assert.rejects(sendReads({ reads: [] }, () => ({}), null), code('bad_usage'));
});

test('a token bucket and a serving frame refuse a value they cannot print', () => {
  const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 0, now: () => 0 });
  assert.throws(() => bucket.take(Symbol('take')), code('bad_spend'));
  assert.throws(() => createTokenBucket({ capacity: Symbol('capacity') }), code('bad_event'));
  assert.throws(() => createTokenBucket({ refillPerSecond: Symbol('refill') }), code('bad_event'));
  assert.throws(() => httpSrv.bind({ registry: createRegistry(), port: Symbol('port') }), code('bad_usage'));
});

test('a caller value that cannot be printed is still a refusal', () => {
  const weird = Object.create(null);
  assert.throws(() => forbiddenIn(weird), code('unknown_layer'));
  assert.throws(() => assertTier(weird), code('unknown_tier'));
  assert.throws(() => windowMs(weird), code('bad_manifest'));
  assert.throws(() => subjectKey({ kind: weird, value: null }), code('bad_event'));
});

test('an options getter that throws is a refusal, not a TypeError', () => {
  const options = {
    get lifecycle() {
      throw new Error('boom');
    },
  };
  assert.throws(() => createStage(options), code('bad_usage'));
});

test('readJsonFile can refuse a symlink while the default still follows one', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-read-link-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, 'target.json');
  const link = join(dir, 'link.json');
  writeFileSync(target, '{"ok":true}');
  symlinkSync(target, link);
  assert.deepEqual(readJsonFile(link, 'bad_event').value, { ok: true });
  assert.throws(() => readJsonFile(link, 'bad_event', { noFollow: true }), code('bad_event'));
});

test('readJsonFile refuses a dangling symlink under noFollow without waiting for open', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-dangling-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const link = join(dir, 'gone.json');
  try {
    symlinkSync(join(dir, 'absent.json'), link);
  } catch {
    t.skip('symlinks are not available');
    return;
  }
  assert.throws(() => readJsonFile(link, 'bad_event', { noFollow: true }), code('bad_event'));
});
