import test from 'node:test';
import assert from 'node:assert/strict';

import { ACTION, OP_CLASS } from '../src/contract.mjs';
import { TRACE_SCHEMA, audit, createTrace, fromJSON } from '../src/trace.mjs';
import { PipeRefusal } from '../src/refusals.mjs';

// A trace file is input a caller names, and the marker is not the shape. A
// document that carried `trace: 1` and no entries reached `audit` and threw
// `TypeError: Cannot read properties of undefined (reading 'filter')`, which the
// CLI reported as exit 70 - an engine bug - when the file was the bug. The same
// document through `receipt` threw out of `actionOf` for the same reason.
test('a trace document without an entries list is refused, not audited', () => {
  for (const document of [
    { schema: TRACE_SCHEMA, pipe: 'p' },
    { schema: TRACE_SCHEMA, pipe: 'p', entries: null },
    { schema: TRACE_SCHEMA, pipe: 'p', entries: 'x' },
    { schema: TRACE_SCHEMA, pipe: 'p', entries: { 0: { phase: 'plan' } } },
  ]) {
    assert.throws(
      () => fromJSON(document),
      (error) => error instanceof PipeRefusal && error.code === 'trace_missing' && /entries/.test(error.detail),
    );
    assert.throws(() => audit(document), (error) => error instanceof PipeRefusal && error.code === 'trace_missing');
  }
});

test('a trace marker that cannot be printed is still a refusal', () => {
  assert.throws(
    () => fromJSON({ schema: Symbol('trace'), pipe: 'p', entries: [] }),
    (error) => error instanceof PipeRefusal && error.code === 'trace_missing',
  );
});

test('a trace names its pipe, and a non-string pipe is not coerced', () => {
  for (const pipe of [undefined, null, '', 7, true]) {
    assert.throws(
      () => fromJSON({ schema: TRACE_SCHEMA, pipe, entries: [] }),
      (error) => error instanceof PipeRefusal && error.code === 'trace_missing' && /pipe/.test(error.detail),
    );
    assert.throws(() => audit({ schema: TRACE_SCHEMA, pipe, entries: [] }), (error) => error instanceof PipeRefusal && error.code === 'trace_missing');
  }
});

test('a trace entry names a phase and a plan action from the vocabulary', () => {
  for (const entry of [
    { phase: 'later' },
    { phase: 'plan', event: 'e1', class: 'serial', seq: 0, action: 'forwarded' },
    { phase: 'plan', event: 'e1', class: 'serial', seq: 0 },
  ]) {
    assert.throws(
      () => fromJSON({ schema: TRACE_SCHEMA, pipe: 'p', entries: [entry] }),
      (error) => error instanceof PipeRefusal && error.code === 'trace_missing',
      `an entry ${JSON.stringify(entry)} is refused`,
    );
  }
});

test('a plan key and seq are checked before audit compares them', () => {
  for (const entry of [
    { phase: 'plan', event: 'e1', class: 'serial', action: 'forward', key: '', seq: 0 },
    { phase: 'plan', event: 'e1', class: 'serial', action: 'forward', key: Symbol('key'), seq: 0 },
    { phase: 'plan', event: 'e1', class: 'serial', action: 'forward', key: 'k', seq: Symbol('seq') },
    { phase: 'plan', event: 'e1', class: 'serial', action: 'forward', key: 'k', seq: 1.5 },
  ]) {
    assert.throws(
      () => fromJSON({ schema: TRACE_SCHEMA, pipe: 'p', entries: [entry] }),
      (error) => error instanceof PipeRefusal && error.code === 'trace_missing',
      'a plan key and seq are read by audit, so the door checks them',
    );
  }
});

test('a plan without a sequence is refused, because the order check would skip it', () => {
  const trace = {
    schema: TRACE_SCHEMA,
    pipe: 'p',
    entries: [
      { phase: 'plan', event: 'e1', key: 'k', class: 'coalescible', action: 'forward', reason: 'clean' },
    ],
  };
  assert.throws(
    () => fromJSON(trace),
    (error) => error instanceof PipeRefusal && error.code === 'trace_missing' && /seq/.test(error.detail),
  );
  assert.throws(() => audit(trace), (error) => error instanceof PipeRefusal && error.code === 'trace_missing');
});

test('a plan names its event and a class audit can compare', () => {
  for (const entry of [
    { phase: 'plan', class: 'serial', seq: 0, action: 'forward' },
    { phase: 'plan', event: '', class: 'serial', seq: 0, action: 'forward' },
    { phase: 'plan', event: 'e1', seq: 0, action: 'forward' },
    { phase: 'plan', event: 'e1', class: 'teleport', seq: 0, action: 'forward' },
    { phase: 'settle', outcome: { rendering: 'virtual' } },
  ]) {
    assert.throws(
      () => fromJSON({ schema: TRACE_SCHEMA, pipe: 'p', entries: [entry] }),
      (error) => error instanceof PipeRefusal && error.code === 'trace_missing',
      `an entry ${JSON.stringify(entry)} is refused`,
    );
  }
});

test('a trace entry that is not an object is refused by the same door', () => {
  for (const entry of [null, 'plan', 7, ['plan']]) {
    assert.throws(
      () => fromJSON({ schema: TRACE_SCHEMA, pipe: 'p', entries: [entry] }),
      (error) => error instanceof PipeRefusal && error.code === 'trace_missing' && /entry/.test(error.detail),
    );
  }
});

test('a settle with no plan is an effect nobody decided', () => {
  const trace = {
    schema: TRACE_SCHEMA,
    pipe: 'p',
    entries: [
      { phase: 'plan', event: 'e1', key: 'k', class: 'serial', seq: 0, action: 'forward', verdict: 'HELD', reason: 'clean', attribution: { consumer: 'p', capability: 'pipe:p', budget: 1 } },
      { phase: 'settle', event: 'e1', outcome: { rendering: 'virtual' } },
      { phase: 'settle', event: 'e2', outcome: { rendering: 'virtual' } },
    ],
  };
  const result = audit(trace);
  assert.equal(result.ok, false);
  assert.ok(result.findings.some((finding) => finding.property === 1 && /without a plan/.test(finding.detail)));
  assert.throws(() => { result.findings.push({ property: 9 }); }, TypeError);
  assert.throws(() => { result.findings[0].verdict = 'HELD'; }, TypeError);
});

test('a plan with no key is not one per-key order group', () => {
  const attributed = { consumer: 'pipe', capability: 'pipe:pipe', budget: 1 };
  const trace = {
    schema: TRACE_SCHEMA,
    pipe: 'p',
    budget: 2,
    entries: [
      { phase: 'plan', event: 'e1', seq: 1, class: 'serial', action: 'forward', verdict: 'HELD', reason: 'clean', attribution: attributed },
      { phase: 'plan', event: 'e2', seq: 0, class: 'serial', action: 'forward', verdict: 'HELD', reason: 'clean', attribution: attributed },
      { phase: 'settle', event: 'e1', outcome: { rendering: 'virtual', ok: true } },
      { phase: 'settle', event: 'e2', outcome: { rendering: 'virtual', ok: true } },
    ],
  };
  const result = audit(trace);
  assert.equal(result.findings.filter((entry) => entry.property === 6).length, 0, 'a keyless event has no per-key order');
  assert.equal(result.ok, true);
});

test('the guard does not refuse a trace that can be audited', () => {
  const trace = {
    schema: TRACE_SCHEMA,
    pipe: 'p',
    tier: 'private',
    mode: 'live',
    budget: 1,
    entries: [
      { phase: 'plan', event: 'e1', key: 'k', class: 'serial', seq: 0, action: 'forward', verdict: 'HELD', reason: 'clean', attribution: { consumer: 'p', capability: 'pipe:p', budget: 1 } },
      { phase: 'settle', event: 'e1', outcome: { ok: true, rendering: 'virtual' } },
    ],
  };
  assert.deepEqual(fromJSON(trace), trace);
  assert.equal(audit(trace).verdict, 'HELD');
});


test('a trace input is copied once, so a stateful getter cannot answer the validator and the audit differently', () => {
  let reads = 0;
  const trace = {
    get schema() { reads += 1; return reads === 1 ? TRACE_SCHEMA : 'trace: 2'; },
    pipe: 'p',
    entries: [],
  };
  const parsed = fromJSON(trace);
  assert.equal(parsed.schema, TRACE_SCHEMA);
  assert.equal(parsed.entries.length, 0);
  assert.equal(reads, 1);
});

test('a trace is append-only, so a planned entry cannot be rewritten after the effect', () => {
  const trace = createTrace({ pipe: 'p', tier: 'staging' });
  const payload = { value: 'one' };
  trace.plan({ event: 'e1', key: 'k', class: OP_CLASS.SERIAL, seq: 0, action: ACTION.FORWARD, reason: 'r', payload });
  payload.value = 'two';
  assert.equal(trace.entries[0].payload.value, 'one');
  assert.throws(() => { trace.entries.push({ phase: 'plan', event: 'e2' }); }, TypeError);
  const json = trace.toJSON();
  assert.throws(() => { json.entries.push({ phase: 'plan', event: 'e2' }); }, TypeError);
  const settle = { ok: true };
  trace.settle('e1', settle);
  settle.ok = false;
  assert.equal(trace.entries[1].outcome.ok, true);
});

test('a trace names a real tier and carries a whole-number budget', () => {
  assert.throws(() => createTrace({ pipe: 'p', tier: 'nope' }), (error) => error instanceof PipeRefusal && error.code === 'unknown_tier');
  assert.throws(() => createTrace({ pipe: 'p', budget: '10' }), (error) => error instanceof PipeRefusal && error.code === 'bad_usage');
  const trace = createTrace({ pipe: 'p', budget: 10 }).toJSON();
  assert.throws(() => fromJSON({ ...trace, budget: '10' }), (error) => error instanceof PipeRefusal && error.code === 'trace_missing');
  assert.throws(() => fromJSON({ ...trace, tier: 'nope' }), (error) => error instanceof PipeRefusal && error.code === 'unknown_tier');
  assert.equal(fromJSON(trace).budget, 10);
  assert.throws(() => createTrace({ pipe: 'p', mode: 'audit-please' }), (error) => error instanceof PipeRefusal && error.code === 'bad_usage');
  assert.throws(() => fromJSON({ ...trace, mode: 'audit-please' }), (error) => error instanceof PipeRefusal && error.code === 'bad_usage');
});

test('a trace handle is frozen, so plan and settle cannot be replaced', () => {
  const trace = createTrace({ pipe: 'p' });
  assert.throws(() => { trace.plan = () => {}; }, TypeError);
  assert.throws(() => { trace.settle = () => {}; }, TypeError);
});

test('a trace plan entry getter that throws is bad_usage, not a TypeError', () => {
  const trace = createTrace({ pipe: 'p' });
  assert.throws(
    () => trace.plan({ get event() { throw new Error('boom'); } }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_usage',
  );
});
