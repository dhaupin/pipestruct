import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ACTION } from '../src/contract.mjs';
import { RECEIPT_META_KEYS, RECORD_KEYS, actionOf, assertRecord, receiptFor, sha256 } from '../src/records.mjs';
import { createTrace } from '../src/trace.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (expected) => (error) => error?.code === expected;

const traceFile = (plans, settles = []) => {
  const trace = createTrace({ pipe: 'pipe-write-coalesce', tier: 'staging' });
  for (const plan of plans) trace.plan(plan);
  for (const [event, outcome] of settles) trace.settle(event, outcome);
  const path = join(mkdtempSync(join(tmpdir(), 'pipestruct-receipt-')), 'trace.json');
  writeFileSync(path, JSON.stringify(trace.toJSON(), null, 2));
  return path;
};

test('a trace becomes a .this receipt, and the id names the hash of the trace', () => {
  const path = traceFile([{ event: { id: 'e1' }, action: ACTION.FORWARD }], [[{ id: 'e1' }, { action: ACTION.FORWARD }]]);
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
  const path = traceFile([{ event: { id: 'e1' }, action: ACTION.FORWARD }]);
  const record = receiptFor(path);
  assert.deepEqual(Object.keys(record).filter((key) => !RECORD_KEYS.includes(key)), [], 'no key outside the shape');
  assert.deepEqual(Object.keys(record).sort(), ['at', 'id', 'kind', 'meta', 'payload', 'producer', 'subject'], 'and no required key missing');
  assert.deepEqual(Object.keys(record.meta).sort(), [...RECEIPT_META_KEYS].sort());
  assert.throws(() => assertRecord({ ...record, note: 'extra' }), code('schema_violation'));
  const { meta, ...withoutMeta } = record;
  assert.throws(() => assertRecord(withoutMeta), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, id: 'receipt-1' }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, meta: { ...meta, moved: '' } }), code('schema_violation'));
});

test('the action a receipt names is the most severe thing the run did', () => {
  const trace = (actions) => ({ entries: actions.map((action) => ({ phase: 'plan', action })) });
  assert.equal(actionOf(trace([ACTION.FORWARD, ACTION.FORWARD])), 'forward');
  assert.equal(actionOf(trace([ACTION.FORWARD, ACTION.MERGE])), 'merge');
  assert.equal(actionOf(trace([ACTION.MERGE, ACTION.DEFER])), 'defer');
  assert.equal(actionOf(trace([ACTION.DEFER, ACTION.DROP])), 'drop', 'a drop outranks a defer');
  assert.equal(actionOf(trace([ACTION.DEGRADE])), 'degrade');
  assert.equal(actionOf({ entries: [] }), 'forward', 'a run with no plan is a run that planned nothing');
});

test('something that is not a trace is refused rather than dressed as a receipt', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'pipestruct-receipt-')), 'not-a-trace.json');
  writeFileSync(path, JSON.stringify({ schema: 'something: 9' }));
  assert.throws(() => receiptFor(path), code('trace_missing'));
});

test('the CLI writes the record where it is told, and prints it either way', () => {
  const path = traceFile([{ event: { id: 'e1' }, action: ACTION.DROP }]);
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
