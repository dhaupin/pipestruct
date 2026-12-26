import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTION } from '../src/contract.mjs';
import { META_KEYS, assertRecord, fanoutFor, sha256 } from '../src/records.mjs';
import { createTrace } from '../src/trace.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(root, 'bin', 'cli.mjs');
const code = (expected) => (error) => error?.code === expected;

const traceFile = (name, pipe, budget, plans, settles) => {
  const trace = createTrace({ pipe, tier: 'staging', budget });
  for (const [index, plan] of plans.entries()) trace.plan({ seq: index, ...plan });
  for (const [event, outcome] of settles) trace.settle(event, outcome);
  const path = join(mkdtempSync(join(tmpdir(), `pipestruct-fanout-${name}-`)), 'trace.json');
  writeFileSync(path, JSON.stringify(trace.toJSON(), null, 2));
  return path;
};

const attempt = (event, action, remaining) => ({
  event,
  action,
  class: action === 'drop' ? 'serial' : 'read',
  key: null,
  attribution: { consumer: 'pipe', capability: 'pipe:pipe', budget: 10, remaining },
});

// One action, two attempts: the first forwarded twice, the second dropped one
// and deferred one. The fan-out must report the action, not the attempts.
const twoAttempts = () => ({
  action: 'answer:patient-42',
  first: traceFile('first', 'pipe-a', 10, [attempt('e1', ACTION.FORWARD, 9), attempt('e2', ACTION.FORWARD, 8)], [
    ['e1', { rendering: 'virtual' }],
    ['e2', { rendering: 'virtual' }],
  ]),
  second: traceFile('second', 'pipe-b', 10, [attempt('e3', ACTION.DROP, 10), attempt('e4', ACTION.FORWARD, 9)], [
    ['e3', { dropped: true }],
    ['e4', { deferred: true }],
  ]),
});

test('a fan-out names its producer and its by, and a coercion is not a name', () => {
  const { action, first } = twoAttempts();
  assert.throws(() => fanoutFor({ action, traces: [first], location: 'fanout.json', by: true }), code('bad_usage'));
  assert.throws(() => fanoutFor({ action, traces: [first], location: 'fanout.json', producer: 7 }), code('bad_usage'));
});

test('a fan-out is one action over its attempts, and its body names each trace by hash', () => {
  const { action, first, second } = twoAttempts();
  const result = fanoutFor({
    action,
    traces: [first, second],
    by: 'dhaupin',
    at: '2026-12-21T00:00:00.000Z',
    location: 'private/fanouts/answer.json',
  });
  const { record, body, bytes } = result;
  const hash = sha256(bytes);

  assert.equal(record.kind, 'fanout');
  assert.equal(record.subject, action);
  assert.equal(record.id, `sha256:${hash}:fanout`);
  assert.equal(record.payload.sha256, hash);
  assert.equal(record.payload.location, 'private/fanouts/answer.json');
  assert.equal(record.meta.moved, hash, 'what moved is the body this record points at');
  assert.equal(record.meta.attempts, 2);
  assert.equal(record.meta.action, 'drop', 'a drop in any attempt outranks a forward');
  assert.equal(record.meta.by, 'dhaupin');
  assert.deepEqual(Object.keys(record.meta).sort(), [...META_KEYS.fanout].sort(), 'the meta is exactly its closed shape');

  assert.equal(body.schema, 'fanout: 1');
  assert.equal(body.action, action);
  assert.equal(body.attempts.length, 2);
  assert.equal(body.attempts[0].pipe, 'pipe-a');
  assert.equal(body.attempts[0].action, 'forward');
  assert.equal(body.attempts[0].forwards, 2);
  assert.equal(body.attempts[0].remaining, 8, 'the last plan carries the remaining budget');
  assert.equal(body.attempts[0].trace.sha256, sha256(readFileSync(first)));
  assert.equal(body.attempts[1].pipe, 'pipe-b');
  assert.equal(body.attempts[1].action, 'drop');
  assert.equal(body.attempts[1].dropped, 1);
  assert.equal(body.attempts[1].deferred, 1, 'a settled deferral counts as a deferral');
  assert.equal(assertRecord(record).kind, 'fanout');
});

test('the fan-out meta is closed and its attempts must be a positive whole number', () => {
  const { action, first } = twoAttempts();
  const { record } = fanoutFor({ action, traces: [first], location: 'fanout.json' });
  assert.deepEqual(Object.keys(record.meta).sort(), ['action', 'attempts', 'by', 'moved']);
  assert.throws(() => assertRecord({ ...record, meta: { ...record.meta, attempts: 0 } }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, meta: { ...record.meta, attempts: 1.5 } }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, meta: { ...record.meta, action: 'forwarded' } }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, meta: { ...record.meta, moved: '' } }), code('schema_violation'));
  assert.throws(() => assertRecord({ ...record, id: `sha256:${record.payload.sha256}:tombstone` }), code('schema_violation'));
});

test('an action id names the action, and a bad one is a usage refusal', () => {
  const { first } = twoAttempts();
  for (const action of ['', 'two words', 'line\nbreak', 'a'.repeat(257), '-starts-with-a-dash']) {
    assert.throws(
      () => fanoutFor({ action, traces: [first], location: 'fanout.json' }),
      code('bad_usage'),
      `${JSON.stringify(action)} is not an action id`,
    );
  }
});

test('a fan-out with no attempt, a missing trace or a broken trace is a refusal', () => {
  const { action, first } = twoAttempts();
  assert.throws(() => fanoutFor({ action, traces: [], location: 'fanout.json' }), code('bad_usage'));
  assert.throws(() => fanoutFor({ action, traces: [join(tmpdir(), 'absent-fanout.json')], location: 'fanout.json' }), code('trace_missing'));
  const broken = join(mkdtempSync(join(tmpdir(), 'pipestruct-fanout-broken-')), 'trace.json');
  writeFileSync(broken, JSON.stringify({ schema: 'trace: 1' }, null, 2));
  assert.throws(() => fanoutFor({ action, traces: [broken], location: 'fanout.json' }), code('trace_missing'));
});

test('the CLI writes the body and the record, and a missing action is a named refusal', () => {
  const { action, first, second } = twoAttempts();
  const scratch = mkdtempSync(join(tmpdir(), 'pipestruct-fanout-cli-'));
  const recordPath = join(scratch, 'record.json');
  const run = spawnSync(process.execPath, [cli, 'fanout', '--action', action, first, second, '--out', recordPath], {
    cwd: scratch,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const output = JSON.parse(run.stdout);
  assert.equal(output.verb, 'fanout');
  assert.equal(output.record.kind, 'fanout');
  assert.equal(output.body.attempts, 2);

  const bodyPath = join(scratch, 'fanout-answer-patient-42.json');
  const body = JSON.parse(readFileSync(bodyPath, 'utf8'));
  assert.equal(body.schema, 'fanout: 1');
  assert.equal(body.attempts.length, 2);
  const written = JSON.parse(readFileSync(recordPath, 'utf8'));
  assert.equal(written.id, `sha256:${sha256(readFileSync(bodyPath))}:fanout`);
  assert.equal(written.payload.sha256, sha256(readFileSync(bodyPath)));

  const refused = spawnSync(process.execPath, [cli, 'fanout', first], { cwd: scratch, encoding: 'utf8' });
  assert.equal(refused.status, 2);
  assert.equal(JSON.parse(refused.stderr).code, 'pipestruct_bad_usage');
});

test('a fan-out body path that cannot be written is a refusal, not an engine error', () => {
  const { action, first } = twoAttempts();
  const scratch = mkdtempSync(join(tmpdir(), 'pipestruct-fanout-write-'));
  const missing = join(scratch, 'missing', 'fanout.json');
  const run = spawnSync(process.execPath, [
    cli, 'fanout', '--action', action, first, '--location', missing,
  ], { cwd: scratch, encoding: 'utf8' });
  assert.equal(run.status, 2, run.stderr);
  assert.equal(JSON.parse(run.stderr).code, 'pipestruct_bad_usage');
  assert.equal(run.stdout, '');
});

test('a fan-out body is frozen, so its attempts cannot be rewritten after the hash', () => {
  const { action, first, second } = twoAttempts();
  const { body } = fanoutFor({ action, traces: [first, second], location: 'out.json' });
  assert.throws(() => { body.attempts.push({ pipe: 'forged' }); }, TypeError);
  assert.throws(() => { body.action = 'forged'; }, TypeError);
});
