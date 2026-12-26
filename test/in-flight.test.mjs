// A rate limit counts calls per window; a secondary limit also counts calls open
// at once. This drives the shipped gate through both halves: the cap refuses to
// let a second call out while the first is open, and every path that acquires a
// slot releases it, including a transport that throws.

import assert from 'node:assert/strict';
import test from 'node:test';

import { planWrites, sendPlan, sendReads } from '../connectors/github-rest/gate.js';
import { SUBJECT } from '../src/budget.mjs';
import { createInFlight } from '../src/levers.mjs';
import { isRefusal } from '../src/refusals.mjs';

const code = (expected) => (error) => isRefusal(error) && error.code === expected;
const token = (value) => ({ kind: SUBJECT.TOKEN, value });

// Comments are serial, so a plan of them is a list of calls with no merge and no
// read, which is the simplest thing that reaches the transport.
const plan = (count = 2) => planWrites(Array.from({ length: count }, (_, index) => ({
  id: `op-${index}`,
  method: 'POST',
  path: '/repos/o/r/issues/1/comments',
  payload: `step ${index}`,
})));

test('a shared in-flight cap keeps two concurrent plans under the ceiling', async () => {
  const gate = createInFlight({ limit: 1 });
  let active = 0;
  let peak = 0;
  const transport = async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setImmediate(resolve));
    active -= 1;
    return { status: 201 };
  };

  const [first, second] = await Promise.all([
    sendPlan(plan(1), transport, { inFlight: gate, subject: token('ghp_1') }),
    sendPlan(plan(1), transport, { inFlight: gate, subject: token('ghp_1') }),
  ]);

  assert.equal(peak, 1, 'the transport never sees more than the cap in flight');
  assert.equal(first.sent.length + first.deferred.length, 1);
  assert.equal(second.sent.length + second.deferred.length, 1);
  const deferred = [...first.deferred, ...second.deferred];
  assert.equal(deferred.length, 1, 'the call over the cap is deferred, not dropped');
  assert.equal(deferred[0].reason, 'in-flight');
  assert.equal(gate.inFlight, 0, 'every acquired slot was released');
});

test('a cap of one still sends a sequential plan, because each call releases before the next', async () => {
  const gate = createInFlight({ limit: 1 });
  const result = await sendPlan(plan(3), () => ({ status: 201 }), { inFlight: gate, subject: token('ghp_1') });
  assert.equal(result.sent.length, 3);
  assert.equal(result.deferred.length, 0);
  assert.equal(gate.inFlight, 0);
});

test('a transport that throws still releases the slot', async () => {
  const gate = createInFlight({ limit: 1 });
  await assert.rejects(
    sendPlan(plan(1), () => { throw new Error('boom'); }, { inFlight: gate, subject: token('ghp_1') }),
    /boom/,
  );
  assert.equal(gate.inFlight, 0, 'the slot is released on the throw path too');
});

test('an in-flight cap without a subject is refused, because a cap with no owner is not a cap', async () => {
  await assert.rejects(
    sendPlan(plan(1), () => ({ status: 201 }), { inFlight: createInFlight({ limit: 1 }) }),
    code('bad_event'),
  );
});

test('a custom in-flight cap is checked for every method the gates call', async () => {
  const writes = plan(1);
  const reads = planWrites([{ id: 'r', method: 'GET', path: '/repos/o/r/issues/7' }]);
  for (const inFlight of [
    { release: () => {}, waitSeconds: 1 },
    { acquire: () => true, waitSeconds: 1 },
    { acquire: () => false, release: () => {}, waitSeconds: Number.NaN },
  ]) {
    await assert.rejects(
      sendPlan(writes, () => ({ status: 201 }), { inFlight, subject: token('ghp_1') }),
      code('bad_event'),
      'sendPlan refuses a cap missing acquire, missing release, or carrying a bad wait',
    );
    await assert.rejects(
      sendReads(reads, () => ({ status: 200 }), { inFlight, subject: token('ghp_1') }),
      code('bad_event'),
      'sendReads refuses the same shape',
    );
  }
});

test('an in-flight cap whose field cannot be read is bad_event, not a ReferenceError', async () => {
  const hostile = { release: () => {}, waitSeconds: 1 };
  Object.defineProperty(hostile, 'acquire', { get() { throw new Error('no acquire'); } });
  await assert.rejects(
    sendPlan(plan(1), () => ({ status: 201 }), { inFlight: hostile, subject: token('ghp_1') }),
    code('bad_event'),
  );
});

test('an in-flight cap is read once, so a getter cannot change acquire after the gate', async () => {
  let reads = 0;
  const flip = {
    release: () => {},
    waitSeconds: 1,
    get acquire() {
      reads += 1;
      return reads === 1 ? () => false : 5;
    },
  };
  const result = await sendPlan(plan(1), () => ({ status: 201 }), { inFlight: flip, subject: token('ghp_1') });
  assert.equal(result.deferred[0].reason, 'in-flight');
  assert.equal(reads, 1, 'the cap was read once');
});

test('the in-flight table is capped rather than growing with every subject', () => {
  assert.throws(() => createInFlight({ limit: 1, maxSubjects: 0 }), code('bad_event'));
  const gate = createInFlight({ limit: 2, maxSubjects: 1 });
  assert.equal(gate.acquire(token('ghp_1')), true);
  assert.throws(() => gate.acquire(token('ghp_2')), code('budget_exhausted'));
  gate.release(token('ghp_1'));
  assert.equal(gate.acquire(token('ghp_2')), true);
  assert.equal(gate.inFlightFor(token('ghp_2')), 1);
});

test('the in-flight deferral is jittered by the call id and replays identically', async () => {
  const run = async () => {
    const gate = createInFlight({ limit: 1, waitMs: 1000 });
    gate.acquire(token('ghp_1'));
    const result = await sendPlan(plan(1), () => ({ status: 201 }), {
      inFlight: gate,
      subject: token('ghp_1'),
      jitterRatio: 0.5,
    });
    return result.deferred[0].retryAfterSeconds;
  };
  const first = await run();
  assert.ok(first >= 1 && first <= 2, `wait ${first} is inside the band`);
  assert.equal(await run(), first, 'the same plan produces the same wait');
});

// Jitter spreads a wait; it does not lift the cap that keeps a header from
// parking a call for three thousand years.
test('jitter never lifts a throttle wait above the one-hour cap', async () => {
  const { deferred } = await sendPlan(plan(1), () => ({
    status: 429,
    headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '99999999999' },
  }), { at: 1_700_000_000_000, jitterRatio: 1 });
  assert.equal(deferred[0].retryAfterAsked, 99999999999 - 1700000000);
  assert.ok(deferred[0].retryAfterSeconds <= 3600, `wait ${deferred[0].retryAfterSeconds} is capped`);
});

test('a throwing transport is a transport_failed refusal, not a bare throw', async () => {
  await assert.rejects(
    sendPlan(plan(1), () => { throw new Error('wire down'); }, { subject: token('ghp_1') }),
    code('transport_failed'),
  );
});
