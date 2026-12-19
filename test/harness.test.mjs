import test from 'node:test';
import assert from 'node:assert/strict';

import { OP_CLASS } from '../src/contract.mjs';
import { createBudget } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { runPipe } from '../src/harness.mjs';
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
