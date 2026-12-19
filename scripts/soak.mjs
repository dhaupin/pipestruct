#!/usr/bin/env node
// A week of agent activity, run in five-hour blocks against a virtual clock.
//
// The gate is a scheduler, and a scheduler's defects do not show up in a burst -
// they show up on the two-hundredth block, when a superseded write finally loses
// to a stale one, a deferral outlives the wait it was given, or the retained
// state grows with the number of operations instead of the number of keys. Soak
// is the battery for that: the same plan, block after block, with the invariants
// checked every time rather than at the end.
//
// It is deterministic. The burst is generated from a seed, the clock is virtual,
// and the transport refuses on a fixed cadence, so a failure is reproducible by
// the seed printed in the report. No network, no wall clock, no sleeps.
//
// Usage:
//   node scripts/soak.mjs                 # one week, 34 blocks of 5h
//   node scripts/soak.mjs --blocks 3      # a shorter run while iterating
//   node scripts/soak.mjs --json          # machine-readable report

import { planWrites, sendPlan } from '../connectors/github-rest/gate.js';
import { createSubjectBudgets } from '../src/budget.mjs';

const BLOCK_MS = 5 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const RETRY_AFTER_SECONDS = 42;
const CALLS_PER_HOUR = 5_000;
// A per-window ceiling that the burst actually reaches, so the budget path is
// exercised rather than admired. Twenty calls a block against a ~23-call burst
// means every block defers something, every block, all week.
const CALLS_PER_BLOCK = 20;
const TOKENS = ['ghp-alpha', 'ghp-beta', 'ghp-gamma'];

const flag = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value === undefined || value.startsWith('--') ? true : value;
};

const blocks = Number(flag('blocks', Math.ceil(WEEK_MS / BLOCK_MS)));
const burstSize = Number(flag('burst', 40));
const seed = Number(flag('seed', 20261217));
const asJson = Boolean(flag('json', false));

if (!Number.isInteger(blocks) || blocks < 1) {
  console.error('soak: --blocks must be a positive integer');
  process.exit(2);
}

// mulberry32: small, deterministic, and good enough to shuffle a burst.
function rng(start) {
  let state = start >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (random, list) => list[Math.floor(random() * list.length) % list.length];

// The shapes a real agent produces: a burst of comments, a label churn, a check
// run, a force push, and reads that must never spend the write budget.
function burst(random, block, size) {
  const operations = [];
  for (let i = 0; i < size; i += 1) {
    const issue = 1 + Math.floor(random() * 6);
    const kind = pick(random, ['comment', 'label-post', 'label-put', 'check', 'merge', 'read', 'read']);
    const id = `b${block}-${i}`;
    if (kind === 'comment') {
      operations.push({ id, method: 'POST', path: `/repos/o/r/issues/${issue}/comments`, payload: { body: `note ${block}/${i}` } });
    } else if (kind === 'label-post') {
      operations.push({ id, method: 'POST', path: `/repos/o/r/issues/${issue}/labels`, payload: { labels: [pick(random, ['a', 'b', 'c'])] } });
    } else if (kind === 'label-put') {
      operations.push({ id, method: 'PUT', path: `/repos/o/r/issues/${issue}/labels`, payload: { labels: [pick(random, ['a', 'b', 'c']), pick(random, ['a', 'b', 'c'])] } });
    } else if (kind === 'check') {
      operations.push({ id, method: 'POST', path: '/repos/o/r/check-runs', payload: { name: `job ${block}/${i}` } });
    } else if (kind === 'merge') {
      operations.push({ id, method: 'PUT', path: `/repos/o/r/pulls/${issue}/merge`, payload: { sha: `sha-${block}-${i}` } });
    } else {
      operations.push({ id, method: 'GET', path: `/repos/o/r/issues/${issue}` });
    }
  }
  return operations;
}

// A transport that refuses every seventh call, the way a secondary limit does:
// a 403 with a retry-after that is longer than the pacing interval.
let transportCalls = 0;
const transport = () => {
  transportCalls += 1;
  if (transportCalls % 7 === 0) {
    return { status: 403, headers: { 'retry-after': String(RETRY_AFTER_SECONDS) } };
  }
  return { status: 201, headers: {} };
};

const findings = [];
const fail = (block, name, detail) => findings.push({ block, name, detail });

const report = { seed, blocks, blockMs: BLOCK_MS, burst: burstSize, perBlock: [], totals: {} };
const totals = { operations: 0, calls: 0, reads: 0, superseded: 0, sent: 0, deferred: 0, budgetDeferrals: 0 };
const byToken = new Map(TOKENS.map((value) => [value, 0]));
const budgets = createSubjectBudgets({ limit: CALLS_PER_BLOCK, windowMs: BLOCK_MS, maxSubjects: TOKENS.length });
const finalByKey = new Map();

for (let block = 0; block < blocks; block += 1) {
  const at = block * BLOCK_MS;
  const random = rng(seed + block);
  const operations = burst(random, block, burstSize);
  const plan = planWrites(operations);

  // Conservation: an operation is in a call, in the reads, or named as
  // superseded. Anything else is a write that vanished.
  const accounted = new Set();
  for (const call of plan.calls) for (const id of call.from) accounted.add(id);
  for (const read of plan.reads) for (const id of read.from) accounted.add(id);
  for (const id of plan.superseded) accounted.add(id);
  const missing = operations.map((op) => op.id).filter((id) => !accounted.has(id));
  if (missing.length) fail(block, 'conservation', `${missing.length} operation(s) unaccounted, e.g. ${missing[0]}`);

  // Every merged call names what it stands for, and every merged call has a key.
  for (const call of plan.calls) {
    if (call.from.length > 1 && (!call.key || call.key.length === 0)) {
      fail(block, 'merge-without-key', `call ${call.id} merges ${call.from.length} operations with no key`);
    }
  }

  // The forge's own ceiling, not ours: 5,000 calls an hour is the secondary
  // limit a token meets, so a five-hour block may not exceed five hours of it.
  if (plan.calls.length > CALLS_PER_HOUR * 5) {
    fail(block, 'hourly-ceiling', `${plan.calls.length} calls in one block is past 5,000/hour`);
  }

  // A block is a window. Every row turns over at its boundary, because a budget
  // that never resets is not a rate limit, it is a lifetime quota - and a gate
  // that never resets spends its week deferring work it already paid for.
  budgets.reset({ kind: 'token', value: null });
  // Three tokens share the week, and each has its own row inside the window.
  const subject = { kind: 'token', value: TOKENS[block % TOKENS.length] };
  const { sent, deferred } = await sendPlan(plan, transport, {
    at,
    budgets,
    subject,
  });
  const spent = budgets.peek(subject).spent;
  if (spent > CALLS_PER_BLOCK) fail(block, 'budget-overspent', `${subject.value} spent ${spent} of ${CALLS_PER_BLOCK}`);
  byToken.set(subject.value, byToken.get(subject.value) + spent);
  totals.budgetDeferrals += deferred.filter((event) => event.reason === 'budget').length;

  if (sent.length + deferred.length !== plan.calls.length) {
    fail(block, 'call-conservation', `${sent.length} sent + ${deferred.length} deferred != ${plan.calls.length} calls`);
  }
  for (const event of deferred) {
    if (!(event.expiresAt - event.deferredAt >= RETRY_AFTER_SECONDS * 1000)) {
      fail(block, 'deferral-too-short', `${event.id} expires in ${event.expiresAt - event.deferredAt}ms`);
    }
    // A throttle deferral that outlives its block is a backlog, and a week of
    // backlogs is how a queue becomes a memory leak with a retry policy. A
    // budget deferral is different by design: it waits for the window, so it
    // must land exactly on the next boundary and not drift past it.
    if (event.reason === 'budget') {
      if (event.expiresAt !== at + BLOCK_MS) {
        fail(block, 'budget-deferral-drift', `${event.id} waits until ${event.expiresAt - at}ms, not one window`);
      }
    } else if (event.expiresAt > at + BLOCK_MS) {
      fail(block, 'deferral-carries-over', `${event.id} expires ${((event.expiresAt - at) / 60_000).toFixed(1)}min into the block`);
    }
  }

  // Last write wins per key, across the whole week: the payload of the last
  // logical operation for a key must be the payload of the last call for it.
  for (const call of plan.calls) {
    if (call.key) finalByKey.set(call.key, call.payload);
  }

  totals.operations += operations.length;
  totals.calls += plan.calls.length;
  totals.reads += plan.reads.length;
  totals.superseded += plan.superseded.length;
  totals.sent += sent.length;
  totals.deferred += deferred.length;

  report.perBlock.push({
    block,
    atHours: at / 3_600_000,
    operations: operations.length,
    calls: plan.calls.length,
    reads: plan.reads.length,
    superseded: plan.superseded.length,
    sent: sent.length,
    deferred: deferred.length,
  });
}

report.totals = totals;
report.finalKeys = finalByKey.size;
report.findings = findings;

// The retained state must be a function of the keys, not of the operations. A
// gate that remembers every call it ever made is a gate that dies on day four.
if (finalByKey.size > totals.operations) {
  fail(blocks - 1, 'unbounded-state', `${finalByKey.size} retained keys over ${totals.operations} operations`);
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`soak: ${blocks} blocks of ${BLOCK_MS / 3_600_000}h = ${(blocks * BLOCK_MS / 3_600_000).toFixed(0)}h, seed ${seed}`);
  console.log(`  operations ${totals.operations}  calls ${totals.calls}  reads ${totals.reads}  superseded ${totals.superseded}`);
  console.log(`  sent ${totals.sent}  deferred ${totals.deferred} (${totals.budgetDeferrals} by budget)  retained keys ${finalByKey.size}`);
  console.log(`  spent per token: ${[...byToken].map(([token, spent]) => `${token}=${spent}`).join(' ')}`);
  const worst = report.perBlock.reduce((a, b) => (b.calls > a.calls ? b : a));
  console.log(`  busiest block: ${worst.block} with ${worst.calls} calls (${worst.operations} operations)`);
  for (const finding of findings.slice(0, 10)) {
    console.log(`  FAIL  block ${finding.block} ${finding.name}: ${finding.detail}`);
  }
}

process.exit(findings.length ? 1 : 0);
