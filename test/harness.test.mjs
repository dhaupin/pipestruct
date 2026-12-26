import test from 'node:test';
import assert from 'node:assert/strict';

import { ACTION, OP_CLASS, VERDICT } from '../src/contract.mjs';
import { createBudget } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { normalizeEvent, runPipe } from '../src/harness.mjs';
import { createTokenBucket } from '../services/token-bucket/index.js';
import { PipeRefusal } from '../src/refusals.mjs';
import { audit } from '../src/trace.mjs';
import coalescePack from '../packs/public/pipe-write-coalesce/index.js';
import pacePack from '../packs/public/pipe-mutative-pace/index.js';
import cachePack from '../packs/public/pipe-conditional-cache/index.js';
import squashPack from '../packs/public/pipe-tree-squash/index.js';

const virtual = () => resolveRendering(createRenderings(), 'virtual', { tier: 'staging' });

const writes = (count, key = 'repo:a') =>
  Array.from({ length: count }, (_, index) => ({
    id: `w${index + 1}`,
    key,
    class: OP_CLASS.COALESCIBLE,
    seq: index,
    payload: { sha: `sha${index + 1}` },
  }));

test('a coalescing pipe forwards once for three writes of one key', () => {
  const result = runPipe({
    pack: coalescePack,
    events: writes(3),
    rendering: virtual(),
    budget: createBudget(10),
  });
  const forwards = result.receipts.filter((row) => row.outcome === 'virtual');
  assert.equal(forwards.length, 1);
  assert.equal(result.trace.entries.filter((entry) => entry.phase === 'plan').length, 3);
  assert.equal(audit(result.trace).verdict, 'HELD');
});

test('a force push is never coalesced across', () => {
  const events = writes(3);
  events[1].payload.force = true;
  const result = runPipe({
    pack: coalescePack,
    events,
    rendering: virtual(),
    budget: createBudget(10),
  });
  const forwards = result.receipts.filter((row) => row.outcome === 'virtual');
  assert.equal(forwards.length, 2);
  assert.equal(forwards[0].event, 'w2');
  assert.equal(audit(result.trace).ok, true);
});

test('budget exhaustion defers with a named reason instead of dropping', () => {
  const events = Array.from({ length: 5 }, (_, index) => ({
    id: `s${index + 1}`,
    key: `pr:${index + 1}`,
    class: OP_CLASS.SERIAL,
    seq: index,
  }));
  const result = runPipe({
    pack: pacePack,
    events,
    rendering: virtual(),
    budget: createBudget(2),
  });
  const forwards = result.receipts.filter((row) => row.outcome === 'virtual');
  const bounded = result.receipts.filter((row) => row.verdict === 'BOUNDED');
  assert.equal(forwards.length, 2);
  assert.equal(bounded.length, 3);
  assert.equal(result.queue.length, 3);
  assert.ok(result.queue.every((event) => Number.isInteger(event.expiresAt)));
  assert.equal(audit(result.trace).ok, true);
});

test('a pack deferral is queued, audits clean, and owes no settle', () => {
  const pack = {
    id: 'deferring',
    decide: () => ({ verdict: VERDICT.BOUNDED, action: ACTION.DEFER, reason: 'wait for the window', extra: { maxAgeMs: 1_000 } }),
  };
  const result = runPipe({
    pack,
    events: [{ id: 'e1', class: OP_CLASS.READ, seq: 0 }],
    rendering: virtual(),
    budget: createBudget(10),
  });
  assert.equal(result.queue.length, 1);
  assert.equal(result.trace.entries.filter((entry) => entry.phase === 'settle').length, 0);
  assert.equal(audit(result.trace).ok, true, 'a deferred event is not an unsettled forward');
});

test('a later drop, defer or budget deferral does not make an earlier forward stale', () => {
  const events = [
    { id: 'e1', key: 'k', class: OP_CLASS.COALESCIBLE, seq: 0 },
    { id: 'e2', key: 'k', class: OP_CLASS.COALESCIBLE, seq: 1 },
  ];
  const run = (later, budget = 10) => {
    let index = 0;
    const pack = {
      id: 'later-write',
      decide: () => (index++ === 0
        ? { verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'first write' }
        : later),
    };
    return runPipe({ pack, events, rendering: virtual(), budget: createBudget(budget) });
  };

  for (const later of [
    { verdict: VERDICT.HELD, action: ACTION.DROP, reason: 'later write declined' },
    { verdict: VERDICT.BOUNDED, action: ACTION.DEFER, reason: 'later write waits', extra: { maxAgeMs: 1_000 } },
  ]) {
    assert.equal(audit(run(later).trace).ok, true, `a later ${later.action} is not a write`);
  }

  const budgeted = run({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'second write' }, 1);
  assert.equal(budgeted.queue.length, 1);
  assert.equal(audit(budgeted.trace).ok, true, 'a forward that settled as a budget deferral is not a write');
});

test('a pack cannot replace the budget it is handed', () => {
  const pack = {
    id: 'pipe-free',
    decide: ({ budget }) => {
      budget.spend = () => true;
      return { verdict: 'HELD', action: 'forward', reason: 'free' };
    },
  };
  assert.throws(
    () => runPipe({ pack, events: writes(1), rendering: virtual(), budget: createBudget(1) }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_spend',
  );
});

test('a squash pipe folds writes of one tree into one forward', () => {
  const events = [
    { id: 't1', key: 'keystone', class: OP_CLASS.SQUASHABLE, seq: 0, payload: ['a.md'] },
    { id: 't2', key: 'keystone', class: OP_CLASS.SQUASHABLE, seq: 1, payload: ['b.md'] },
    { id: 't3', key: 'keystone', class: OP_CLASS.SQUASHABLE, seq: 2, payload: ['c.md'] },
  ];
  const result = runPipe({
    pack: squashPack,
    events,
    rendering: virtual(),
    budget: createBudget(10),
  });
  const forwards = result.receipts.filter((row) => row.outcome === 'virtual');
  assert.equal(forwards.length, 1);
  assert.deepEqual(result.state.get('keystone'), undefined);
  assert.equal(audit(result.trace).ok, true);
});

test('a cache pipe answers the second read conditionally', () => {
  const result = runPipe({
    pack: cachePack,
    events: [
      { id: 'r1', key: 'repo:a/readme', class: OP_CLASS.READ, seq: 0, payload: { etag: 'W/"abc"' } },
      { id: 'r2', key: 'repo:a/readme', class: OP_CLASS.READ, seq: 1 },
    ],
    rendering: virtual(),
    budget: createBudget(10),
  });
  assert.equal(result.receipts[0].verdict, 'HELD');
  assert.equal(result.receipts[1].verdict, 'SHAPED');
  assert.match(result.receipts[1].reason, /If-None-Match W\/"abc"/);
});

test('an event without a class is a refusal', () => {
  assert.throws(() =>
    runPipe({
      pack: coalescePack,
      events: [{ id: 'x1', key: 'k' }],
      rendering: virtual(),
      budget: createBudget(1),
    }),
  );
});

test('the same run twice produces the same trace', () => {
  const run = () =>
    runPipe({
      pack: coalescePack,
      events: writes(4),
      rendering: virtual(),
      budget: createBudget(10),
    });
  assert.deepEqual(run().trace, run().trace);
});

test('a tampered trace is caught by the audit', () => {
  const result = runPipe({
    pack: coalescePack,
    events: writes(3),
    rendering: virtual(),
    budget: createBudget(10),
  });
  const trace = JSON.parse(JSON.stringify(result.trace));
  const settle = trace.entries.find((entry) => entry.phase === 'settle');
  trace.entries.push({ ...settle });
  const audited = audit(trace);
  assert.equal(audited.verdict, 'LEAKED');
  assert.ok(audited.findings.some((finding) => finding.property === 3));
});

// `normalize` checked the id and the class and took the key as it came, and the
// merge group is built with `event.key ?? event.id`. An empty string is not
// nullish, so every write that named `key: ""` landed in one merge group: two
// unrelated edits folded into one forward and the earlier payload was gone,
// with both receipts saying `merge`. A key is a merge group, so it is a
// non-empty string or nothing, and anything else is the caller's bug named at
// the door - the same rule `assertDecision` applies to a decision key.
test('an event key is a non-empty string or nothing', () => {
  const run = (key) => () => runPipe({
    pack: coalescePack,
    events: [{ ...writes(1)[0], key }],
    rendering: virtual(),
    budget: createBudget(10),
  });

  for (const key of ['', 42, {}, ['a'], 0, false]) {
    assert.throws(
      run(key),
      (error) => error instanceof PipeRefusal && error.code === 'bad_event' && /^w1 has key/.test(error.detail),
      `key ${JSON.stringify(key)} must not reach a merge group`,
    );
  }

  assert.throws(
    () => runPipe({ pack: coalescePack, events: [[Symbol('event')]], rendering: virtual(), budget: createBudget(10) }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event',
    'an array that cannot be printed is a refusal, not a TypeError',
  );

  // Nothing is still a legitimate answer: the event stands on its own id.
  const forwards = (result) => result.receipts.filter((row) => row.outcome === 'virtual').length;
  assert.equal(forwards(run(null)()), 1);
  assert.equal(forwards(run(undefined)()), 1);
  assert.equal(forwards(run('repo:a')()), 1);
});

test('an event reads its own fields, not a prototype, and an uninspectable outcome is refused', () => {
  const inherited = Object.create({ id: 'e1', class: OP_CLASS.SERIAL, payload: { n: 1 } });
  assert.throws(
    () => runPipe({
      pack: coalescePack,
      events: [inherited],
      rendering: virtual(),
      budget: createBudget(10),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event' && /event\.id/.test(error.detail),
  );

  const pack = { id: 'forwarding', decide: () => ({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'forward' }) };
  assert.throws(
    () => runPipe({
      pack,
      events: [{ id: 'e1', class: OP_CLASS.READ, seq: 0, payload: { n: 1 } }],
      rendering: { dials: false, send: () => ({ get then() { throw new Error('getter boom'); } }) },
      budget: createBudget(10),
      tier: 'private',
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event' && /could not be read/.test(error.detail),
  );
});

test('two writes that name no key are two writes, not one merge group', () => {
  const events = [
    { id: 'e1', key: null, class: OP_CLASS.COALESCIBLE, seq: 0, payload: { title: 'first' } },
    { id: 'e2', key: null, class: OP_CLASS.COALESCIBLE, seq: 1, payload: { title: 'second' } },
  ];
  const result = runPipe({ pack: coalescePack, events, rendering: virtual(), budget: createBudget(10) });
  const forwards = result.receipts.filter((row) => row.outcome === 'virtual');
  assert.equal(forwards.length, 2, 'a null key must not fold two writes together');
  assert.deepEqual(forwards.map((row) => row.event), ['e1', 'e2']);
});


test('a merge is refused where it is decided when the event is not mergeable', () => {
  const pack = {
    id: 'serial-merge',
    decide: () => ({ verdict: VERDICT.SHAPED, action: ACTION.MERGE, reason: 'wrong shape' }),
  };
  assert.throws(
    () => runPipe({
      pack,
      events: [{ id: 's1', class: OP_CLASS.SERIAL, seq: 0, payload: { n: 1 } }],
      rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
      budget: createBudget(10),
      tier: 'private',
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_decision' && /serial/.test(error.detail),
  );
});


test('one merge key has one effect, so mixed merge modes are refused at plan time', () => {
  let count = 0;
  const pack = {
    id: 'mixed-modes',
    decide: () => ({
      verdict: VERDICT.HELD,
      action: ACTION.MERGE,
      reason: 'r',
      extra: { mergeMode: count++ === 0 ? 'coalesce' : 'squash' },
    }),
  };
  assert.throws(
    () => runPipe({
      pack,
      events: [
        { id: 'e1', key: 'k', class: OP_CLASS.COALESCIBLE, seq: 0, payload: { v: 1 } },
        { id: 'e2', key: 'k', class: OP_CLASS.COALESCIBLE, seq: 1, payload: { v: 2 } },
      ],
      rendering: virtual(),
      budget: createBudget(2),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_decision' && /squash/.test(error.detail),
  );
});

test('a traveler is read once, so its id cannot pass the gate and name the receipt differently', () => {
  let reads = 0;
  const traveler = {
    get id() {
      reads += 1;
      return reads === 1 ? 'tenant-once' : 'tenant-changed';
    },
    assert: () => true,
  };
  const pack = { id: 'traveler-once', decide: () => ({ verdict: 'HELD', action: 'forward', reason: 'r' }) };
  const result = runPipe({
    pack,
    events: [{ id: 'e1', key: 'k', class: 'serial' }],
    rendering: virtual(),
    budget: createBudget(1),
    traveler,
  });
  assert.equal(result.receipts[0].attribution.consumer, 'tenant-once');
  assert.equal(reads, 1);
});

test('a run result is frozen, so its receipts and queue cannot be extended after the run', () => {
  const result = runPipe({
    pack: { id: 'result-frozen', decide: () => ({ verdict: 'HELD', action: 'forward', reason: 'r' }) },
    events: [{ id: 'e1', key: 'k', class: 'serial' }],
    rendering: virtual(),
    budget: createBudget(1),
  });
  assert.throws(() => { result.receipts.push({ pipe: 'forged' }); }, TypeError);
  assert.throws(() => { result.queue.push({ id: 'forged' }); }, TypeError);
});

test('a pack is read once, so its id cannot pass the gate and name the receipt differently', () => {
  let reads = 0;
  const pack = {
    get id() {
      reads += 1;
      return reads === 1 ? 'pack-once' : 'pack-changed';
    },
    decide: () => ({ verdict: 'HELD', action: 'forward', reason: 'r' }),
  };
  const result = runPipe({
    pack,
    events: [{ id: 'e1', key: 'k', class: 'serial' }],
    rendering: virtual(),
    budget: createBudget(1),
    at: 0,
  });
  assert.equal(result.receipts[0].pipe, 'pack-once');
  assert.equal(reads, 1);
});

test('a rendering is read once by a run, so a send getter cannot pass the gate and then disappear', () => {
  let reads = 0;
  const rendering = {
    dials: false,
    get send() {
      reads += 1;
      return reads === 1 ? () => ({ ok: true, rendering: 'custom' }) : null;
    },
  };
  const pack = { id: 'render-once', decide: () => ({ verdict: 'HELD', action: 'forward', reason: 'r' }) };
  const result = runPipe({ pack, events: [{ id: 'e1', key: 'k', class: 'serial' }], rendering, budget: createBudget(1), at: 0 });
  assert.equal(result.receipts.length, 1);
  assert.equal(reads, 1);
});

test('an async rendering is refused before a promise can settle after the run', () => {
  const pack = {
    id: 'forwarding',
    decide: () => ({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'forward' }),
  };
  assert.throws(
    () => runPipe({
      pack,
      events: [{ id: 'e1', class: OP_CLASS.READ, seq: 0, payload: { n: 1 } }],
      rendering: { dials: false, send: async () => ({ rendering: 'late' }) },
      budget: createBudget(10),
      tier: 'private',
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event' && /promise/.test(error.detail),
  );
});

test('an event class and payload that cannot be read are refusals', () => {
  const base = writes(1)[0];
  assert.throws(
    () => runPipe({
      pack: coalescePack,
      events: [{ ...base, class: Object.create(null) }],
      rendering: virtual(),
      budget: createBudget(10),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event',
  );
  assert.throws(
    () => runPipe({
      pack: coalescePack,
      events: [{ ...base, payload: new Uint8Array([1, 2, 3]) }],
      rendering: virtual(),
      budget: createBudget(10),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event',
  );
});

test('a payload is frozen all the way down, not only to a fixed depth', () => {
  const payload = { v: 1 };
  let cursor = payload;
  for (let index = 0; index < 40; index += 1) {
    cursor.next = { v: index };
    cursor = cursor.next;
  }
  runPipe({
    pack: coalescePack,
    events: [{ ...writes(1)[0], payload }],
    rendering: virtual(),
    budget: createBudget(10),
  });
  assert.throws(() => { cursor.v = 99; }, TypeError);
  assert.throws(() => { cursor.next = {}; }, TypeError);
});

test('a nested value the freeze cannot read is a refusal, not a stack', () => {
  const payload = {};
  Object.defineProperty(payload, 'bad', { enumerable: true, get: () => { throw new Error('boom'); } });
  assert.throws(
    () => runPipe({
      pack: coalescePack,
      events: [{ ...writes(1)[0], payload }],
      rendering: virtual(),
      budget: createBudget(10),
    }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event' && /could not be read/.test(error.detail),
  );
});

test('a sequence that is present but not a whole number is refused, not defaulted', () => {
  assert.throws(
    () => normalizeEvent({ id: 'e1', class: OP_CLASS.SERIAL, seq: '1' }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event' && /seq/.test(error.detail),
  );
});

test('a trace is read once, so its plan cannot pass the shape check and change the call', () => {
  let reads = 0;
  const trace = {
    get plan() {
      reads += 1;
      return reads === 1 ? () => {} : null;
    },
    settle() {},
    toJSON() { return { schema: 'trace: 1', pipe: 'p', entries: [] }; },
  };
  runPipe({
    pack: { id: 'trace-once', decide: () => ({ verdict: 'HELD', action: 'forward', reason: 'r' }) },
    events: [{ id: 'e1', class: OP_CLASS.SERIAL, seq: 0 }],
    rendering: virtual(),
    budget: createBudget(1),
    trace,
  });
  assert.equal(reads, 1);
});

test('a stage phase is read once, even when the stage is a caller-made shape', () => {
  let phaseReads = 0;
  const stage = {
    name: 'request/before',
    lifecycle: 'request',
    get phase() {
      phaseReads += 1;
      return 'during';
    },
    step() {},
    traveler: null,
  };
  runPipe({ pack: { id: 'stage-once', decide: () => ({ verdict: 'HELD', action: 'forward', reason: 'r' }) }, events: [], rendering: virtual(), budget: createBudget(1), stage });
  assert.equal(phaseReads, 1);
});

test('a full budget defers before taking a pace token', () => {
  const bucket = createTokenBucket({ capacity: 1, refillPerSecond: 0, now: () => 0 });
  const result = runPipe({
    pack: { id: 'forward', decide: ({ event }) => ({ verdict: 'HELD', action: 'forward', reason: 'ok', key: event.key }) },
    events: [{ id: 'e1', key: 'k', class: 'serial', seq: 0, payload: {} }],
    rendering: { name: 'http', dials: true, send: () => ({ ok: true }) },
    budget: createBudget(0),
    pace: bucket,
  });
  assert.equal(bucket.tokens, 1, 'the call that did not happen kept its pace token');
  assert.equal(result.receipts[0].action, 'defer');
  assert.equal(result.receipts[0].reason, 'budget exhausted, deferred');
});

test('a rendering whose transport throws is transport_failed and keeps its receipt path', () => {
  assert.throws(() => runPipe({
    pack: { id: 'forward', decide: ({ event }) => ({ verdict: 'HELD', action: 'forward', reason: 'ok', key: event.key }) },
    events: [{ id: 'e1', key: 'k', class: 'serial', seq: 0, payload: {} }],
    rendering: { name: 'http', dials: true, send: () => { throw new Error('wire down'); } },
    tier: 'private',
  }), (error) => error.code === 'transport_failed');
});

test('an event whose fields throw is bad_event at normalize', () => {
  assert.throws(
    () => normalizeEvent(new Proxy({}, { ownKeys() { throw new Error('boom'); } })),
    (error) => error.code === 'bad_event',
  );
});
