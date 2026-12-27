import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ACTION } from '../src/contract.mjs';
import { META_KEYS, RECORD_KEYS, actionOf, assertRecord, fanoutFor, originFor, receiptFor, recipeFor, recordsFor, sha256 } from '../src/records.mjs';
import { createTrace } from '../src/trace.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (expected) => (error) => error?.code === expected;

const traceFile = (plans, settles = []) => {
  const trace = createTrace({ pipe: 'pipe-write-coalesce', tier: 'staging' });
  for (const [index, plan] of plans.entries()) trace.plan({ seq: index, class: 'serial', ...plan });
  for (const [event, outcome] of settles) trace.settle(event, outcome);
  const path = join(mkdtempSync(join(tmpdir(), 'pipestruct-receipt-')), 'trace.json');
  writeFileSync(path, JSON.stringify(trace.toJSON(), null, 2));
  return path;
};

test('a trace becomes a .this receipt, and the id names the hash of the trace', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.FORWARD }], [['e1', { action: ACTION.FORWARD }]]);
  const record = receiptFor(path, { at: '2026-12-19T00:00:00.000Z', by: 'dhaupin', location: 'private/receipts/run.json' });
  const hash = sha256(readFileSync(path));
  assert.equal(record.kind, 'receipt');
  assert.equal(record.id, `sha256:${record.payload.sha256}:receipt`);
  assert.equal(record.subject, 'pipe-write-coalesce');
  assert.equal(record.meta.action, 'forward');
  assert.equal(record.meta.by, 'dhaupin');
  assert.equal(record.meta.moved, record.payload.sha256, 'what moved is the run this record points at');
  assert.equal(record.payload.location, 'private/receipts/run.json');
  assert.equal(record.payload.mediaType, 'application/json');
  assert.ok(record.payload.sha256.length === 64, 'a sha256 hex');
  assert.equal(hash, record.payload.sha256, 'the id names the bytes on disk');
});

test('the record shape is closed: an extra key is refused, a missing one is refused', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.FORWARD }]);
  const record = receiptFor(path);
  assert.deepEqual(Object.keys(record).filter((key) => !RECORD_KEYS.includes(key)), [], 'no key outside the shape');
  assert.deepEqual(Object.keys(record).sort(), ['at', 'id', 'kind', 'meta', 'payload', 'producer', 'subject'], 'and no required key missing');
  assert.deepEqual(Object.keys(record.meta).sort(), [...META_KEYS.receipt].sort());
  assert.throws(() => assertRecord({ ...record, note: 'extra' }), code('schema_violation'));
  const { meta, ...withoutMeta } = record;
  assert.throws(() => assertRecord(withoutMeta), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, id: 'receipt-1' }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, id: 7 }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, at: {} }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, meta: { ...meta, moved: '' } }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, meta: { ...meta, action: 'forwarded' } }), code('schema_violation'), 'a receipt action is the severity vocabulary');
  const inherited = Object.assign(Object.create({ location: 'private/elsewhere' }), { sha256: record.payload.sha256 });
  assert.throws(() => assertRecord({ ...record, payload: inherited }), code('schema_violation'));
});

test('a record is read once, so a getter cannot answer receipt to one check and origin to the next', () => {
  let reads = 0;
  const record = {
    id: 'sha256:abc:receipt',
    subject: 'p',
    producer: 'x',
    at: new Date().toISOString(),
    payload: { sha256: 'abc', mediaType: 'application/json', location: 'trace.json' },
    meta: { action: 'forward', moved: 'abc', by: 'x' },
  };
  Object.defineProperty(record, 'kind', {
    enumerable: true,
    get() {
      reads += 1;
      return reads === 1 ? 'receipt' : 'origin';
    },
  });
  const validated = assertRecord(record);
  assert.equal(validated.kind, 'receipt');
  assert.throws(() => { validated.kind = 'origin'; }, TypeError);
  assert.equal(reads, 1);
});

test('an action reads the entries list once, so a getter cannot answer the shape check and the receipt differently', () => {
  let reads = 0;
  const trace = {
    get entries() {
      reads += 1;
      return reads === 1
        ? [{ phase: 'plan', action: 'forward' }]
        : [{ phase: 'plan', action: 'drop' }];
    },
  };
  assert.equal(actionOf(trace), 'forward');
  assert.equal(reads, 1);
});

test('the action a receipt names is the most severe thing the run did', () => {
  const trace = (actions) => ({ entries: actions.map((action) => ({ phase: 'plan', action })) });
  assert.equal(actionOf(trace([ACTION.FORWARD, ACTION.FORWARD])), 'forward');
  assert.equal(actionOf(trace([ACTION.FORWARD, ACTION.MERGE])), 'merge');
  assert.equal(actionOf(trace([ACTION.MERGE, ACTION.DEFER])), 'defer');
  assert.equal(actionOf(trace([ACTION.DEFER, ACTION.DROP])), 'drop', 'a drop outranks a defer');
  assert.equal(actionOf(trace([ACTION.DEGRADE])), 'degrade');
  assert.equal(actionOf({ entries: [] }), 'forward', 'a run with no plan is a run that planned nothing');
  assert.throws(() => actionOf(null), code('trace_missing'));
  assert.throws(() => actionOf({ entries: null }), code('trace_missing'));
  assert.throws(() => actionOf({ entries: [null] }), code('trace_missing'));
  assert.throws(() => actionOf({ entries: [{ phase: 'plan', action: 'forwarded' }] }), code('trace_missing'), 'an unknown action is not summarized as forward');
  assert.throws(() => actionOf({ entries: [{ phase: 'later' }] }), code('trace_missing'), 'a phase outside plan and settle is not a trace');
});

test('something that is not a trace is refused rather than dressed as a receipt', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'pipestruct-receipt-')), 'not-a-trace.json');
  writeFileSync(path, JSON.stringify({ schema: 'something: 9' }));
  assert.throws(() => receiptFor(path), code('trace_missing'));
  assert.throws(() => receiptFor(join(root, 'packs')), code('trace_missing'), 'a directory is not a trace');
});

test('the CLI writes the record where it is told, and prints it either way', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.DROP }]);
  const out = join(dirname(path), 'receipt.json');
  const run = spawnSync(process.execPath, ['bin/cli.mjs', 'receipt', path, '--by', 'ci', '--out', out], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const printed = JSON.parse(run.stdout);
  assert.equal(printed.record.meta.by, 'ci');
  assert.equal(printed.record.meta.action, 'drop');
  const written = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(written, printed.record, 'the file and the stdout are one record');
});

test('run --trace writes the trace a receipt points at, in one pass', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-receipt-'));
  const events = join(dir, 'events.json');
  const trace = join(dir, 'trace.json');
  writeFileSync(events, JSON.stringify([
    { id: 'e1', key: 'issue:1', class: 'coalescible', seq: 0, payload: { labels: ['a'] } },
    { id: 'e2', key: 'issue:1', class: 'coalescible', seq: 1, payload: { labels: ['b'] } },
  ]));
  const run = spawnSync(process.execPath, [
    'bin/cli.mjs', 'run', '--pack', 'packs/public/pipe-write-coalesce',
    '--events', events, '--tier', 'staging', '--trace', trace,
  ], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).tracePath, trace);
  const record = receiptFor(trace, { by: 'ci' });
  assert.equal(record.subject, 'pipe-write-coalesce');
  assert.equal(record.meta.action, 'merge', 'two label writes became one call');
  assert.equal(record.meta.moved, sha256(readFileSync(trace)));
});

const PACK = 'packs/public/pipe-write-coalesce';
const VERSION = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

test('a recipe is the pack manifest, read by one engine version', () => {
  const recipe = recipeFor(PACK, { version: VERSION });
  assert.equal(recipe.kind, 'recipe');
  assert.equal(recipe.subject, 'pipe-write-coalesce');
  assert.equal(recipe.meta.forge, 'pipestruct');
  assert.equal(recipe.meta.version, VERSION);
  assert.equal(recipe.id, `sha256:${sha256(readFileSync(join(root, PACK, 'pack.json')))}:recipe`);
  assert.deepEqual(Object.keys(recipe.meta).sort(), [...META_KEYS.recipe].sort());
  assert.throws(() => recipeFor(PACK, {}), code('schema_violation'), 'a recipe without a version is another recipe');
});

test('a producer and a by are names, and a coercion is not a name', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.FORWARD }]);
  assert.throws(() => receiptFor(path, { producer: true }), code('bad_usage'));
  assert.throws(() => receiptFor(path, { by: 7 }), code('bad_usage'));
  assert.throws(() => receiptFor(path, { refs: null }), code('schema_violation'));
  assert.throws(() => recipeFor(PACK, { version: VERSION, producer: {} }), code('bad_usage'));
  assert.throws(() => recipeFor(PACK, { version: VERSION, forge: 1 }), code('bad_usage'));
  assert.throws(() => recipeFor(null, { version: VERSION }), code('bad_usage'));
  assert.throws(() => originFor({ tracePath: path, packDir: PACK, version: VERSION, producer: true }), code('bad_usage'));
  assert.throws(() => originFor({ tracePath: path, packDir: PACK, version: VERSION, by: [] }), code('bad_usage'));
});

test('a receipt subject is the trace pipe, and a trace without one is refused', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.FORWARD }]);
  const document = JSON.parse(readFileSync(path, 'utf8'));
  document.pipe = 7;
  writeFileSync(path, JSON.stringify(document));
  assert.throws(() => receiptFor(path), code('trace_missing'));
  assert.throws(() => originFor({ tracePath: path, packDir: PACK, version: VERSION }), code('trace_missing'));
});

test('a recipe refuses a manifest that is not an object or has no name', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-recipe-'));
  writeFileSync(join(dir, 'pack.json'), 'null');
  assert.throws(() => recipeFor(dir, { version: VERSION }), code('bad_manifest'));
  writeFileSync(join(dir, 'pack.json'), JSON.stringify({ name: 7 }));
  assert.throws(() => recipeFor(dir, { version: VERSION }), code('bad_manifest'));
});

test('an origin names the forge, the recipe, the inputs and the outputs', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.MERGE }]);
  const events = join(dirname(path), 'events.json');
  writeFileSync(events, JSON.stringify([{ id: 'e1', key: 'k', class: 'coalescible' }]));
  const origin = originFor({ tracePath: path, packDir: PACK, eventsPath: events, version: VERSION, by: 'ci' });
  assert.equal(origin.kind, 'origin');
  assert.deepEqual(origin.meta.forge, { name: 'pipestruct', version: VERSION });
  assert.equal(origin.meta.recipe.kind, 'recipe');
  assert.equal(origin.meta.recipe.id, recipeFor(PACK, { version: VERSION }).id, 'the origin points at the same recipe');
  assert.equal(origin.meta.inputs.events.sha256, sha256(readFileSync(events)));
  assert.equal(origin.meta.outputs.trace.sha256, sha256(readFileSync(path)));
  assert.equal(origin.meta.outputs.planned, 1);
  assert.deepEqual(Object.keys(origin.meta).sort(), [...META_KEYS.origin].sort());
});

test('an events file that cannot be read is a named refusal, not an engine error', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.FORWARD }]);
  assert.throws(
    () => originFor({ tracePath: path, packDir: PACK, eventsPath: join(root, 'packs'), version: VERSION }),
    code('bad_event'),
    'a directory is not an events file',
  );
  const bad = join(dirname(path), 'events.json');
  writeFileSync(bad, '{ not json');
  assert.throws(() => originFor({ tracePath: path, packDir: PACK, eventsPath: bad, version: VERSION }), code('bad_event'));
});

test('the receipt refs the origin and the recipe, so a tree can walk the run', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.FORWARD }]);
  const { receipt, origin, recipe } = recordsFor({ tracePath: path, packDir: PACK, version: VERSION, by: 'ci' });
  assert.deepEqual(receipt.refs, [{ rel: 'origin', id: origin.id }, { rel: 'recipe', id: recipe.id }]);
  assert.equal(receipt.meta.moved, origin.meta.outputs.trace.sha256, 'one body, two claims about it');
  assert.equal(receipt.subject, recipe.subject);
  assert.deepEqual(Object.keys(recordsFor({ tracePath: path, version: VERSION })), ['receipt'], 'no pack, no forging claim');
});

test('a non-printable meta value is a schema violation, not a stringify throw', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.FORWARD }]);
  const receipt = receiptFor(path);
  assert.throws(
    () => assertRecord({
      ...receipt,
      kind: 'fanout',
      id: receipt.id.replace(':receipt', ':fanout'),
      meta: { action: 'forward', attempts: 1n, moved: receipt.meta.moved, by: 'ci' },
    }),
    code('schema_violation'),
  );
});

test('a record kind with no shape here is refused, not guessed', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.FORWARD }]);
  const receipt = receiptFor(path);
  assert.throws(
    () => assertRecord({ ...receipt, kind: 'approval', id: receipt.id.replace(':receipt', ':approval'), meta: { who: 'x' } }),
    (error) => code('schema_violation')(error) && /no shape here/.test(error.detail),
  );
});

// A forward that settled as a deferral never made the call: pacing or the
// budget said no. The receipt is the audit trail for a throttler, so it must
// not report a call that did not happen — that is the lie `actionOf` exists to
// stop, and reading plans alone told it.
test('a forward that settled as a deferral is a deferral in the receipt', () => {
  const path = traceFile(
    [{ event: 'e1', key: 'a', action: ACTION.FORWARD }, { event: 'e2', key: 'b', action: ACTION.FORWARD }],
    [
      ['e1', { deferred: true, reason: 'budget exhausted, deferred' }],
      ['e2', { rendering: 'virtual', ok: true }],
    ],
  );
  assert.equal(actionOf(JSON.parse(readFileSync(path, 'utf8'))), 'defer');
  assert.equal(receiptFor(path, { at: '2026-12-19T00:00:00.000Z' }).meta.action, 'defer');
});

test('a run that only forwarded is still a forward', () => {
  const path = traceFile(
    [{ event: 'e1', key: 'a', action: ACTION.FORWARD }],
    [['e1', { rendering: 'virtual', ok: true }]],
  );
  assert.equal(receiptFor(path, { at: '2026-12-19T00:00:00.000Z' }).meta.action, 'forward');
});

test('a record payload whose keys cannot be read is schema_violation, not a TypeError', () => {
  const path = traceFile([{ event: 'e1', action: ACTION.FORWARD }]);
  const record = receiptFor(path);
  const hostile = new Proxy({}, { ownKeys() { throw new Error('boom'); } });
  assert.throws(
    () => assertRecord({ ...record, payload: hostile }),
    (error) => error?.code === 'schema_violation',
  );
});

test('an origin meta whose field throws is schema_violation, not a TypeError', () => {
  const record = {
    id: 'sha256:abc:origin',
    kind: 'origin',
    subject: 'pipe-write-coalesce',
    producer: 'pipestruct',
    at: '2026-12-21T00:00:00.000Z',
    payload: { sha256: 'abc', location: 'private/origin.json' },
    meta: new Proxy({ forge: {}, recipe: {}, inputs: {}, outputs: {} }, {
      get(target, key) {
        if (key === 'forge') throw new Error('boom');
        return target[key];
      },
    }),
  };
  assert.throws(() => assertRecord(record), code('schema_violation'));
});

test('a fan-out counts a deferred forward as deferred, not as both', () => {
  const path = traceFile(
    [{ event: 'e1', action: 'forward', verdict: 'HELD', reason: 'allowed' }],
    [['e1', { deferred: true, reason: 'budget exhausted, deferred', rendering: null }]],
  );
  const { body } = fanoutFor({ action: 'one-action', traces: [path], location: 'private/fanout.json' });
  assert.equal(body.attempts[0].forwards, 0);
  assert.equal(body.attempts[0].deferred, 1);
});

test('a record payload whose field throws is schema_violation', () => {
  const payload = new Proxy({ sha256: 'x', location: 'y' }, {
    get(target, key) { if (key === 'sha256') throw new Error('boom'); return target[key]; },
  });
  assert.throws(() => assertRecord({
    id: 'sha256:abc:receipt', kind: 'receipt', subject: 's', producer: 'p',
    at: new Date().toISOString(), payload, meta: { action: 'forward', moved: 'm', by: 'b' },
  }), code('schema_violation'));
});

test('a sparse entries list is trace_missing, not an undefined phase', () => {
  assert.throws(() => actionOf({ entries: new Array(1) }), code('trace_missing'));
});

test('a sparse fan-out trace list is bad_usage, not a body with a hole', () => {
  const traces = new Array(1);
  assert.throws(() => fanoutFor({ action: 'one-action', traces, location: 'private/fanout.json' }), code('bad_usage'));
});
