import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { createFileLedger, createLedgerBudget } from '../src/ledger.mjs';
import { loadPack } from '../src/packs.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const packDir = join(root, 'packs', 'public');
const scratch = () => join(mkdtempSync(join(tmpdir(), 'pipestruct-ledger-')), 'budget.json');
const code = (name) => (error) => error instanceof PipeRefusal && error.code === name;

test('a restart does not refund the quota', () => {
  const path = scratch();
  const first = createLedgerBudget({ limit: 3, ledger: createFileLedger(path) });
  assert.equal(first.spend(2), true);
  assert.equal(first.remaining, 1);

  // A new process builds a new budget from the same file. Two of the three
  // calls are already gone, and nothing about the restart returns them.
  const second = createLedgerBudget({ limit: 3, ledger: createFileLedger(path) });
  assert.equal(second.spent, 2);
  assert.equal(second.remaining, 1);
  assert.equal(second.spend(1), true);
  assert.equal(second.spend(1), false);
});

test('a ledger that cannot be read refuses instead of starting at zero', () => {
  const path = scratch();
  writeFileSync(path, '{ not json');
  assert.throws(
    () => createLedgerBudget({ limit: 3, ledger: createFileLedger(path) }),
    code('ledger_corrupt'),
  );
});

test('a ledger from a future schema refuses', () => {
  const path = scratch();
  writeFileSync(path, `${JSON.stringify({ schemaVersion: 2, spent: 0 })}\n`);
  assert.throws(
    () => createLedgerBudget({ limit: 3, ledger: createFileLedger(path) }),
    code('ledger_corrupt'),
  );
});

test('a spend that cannot be recorded refuses rather than overspending', () => {
  const path = scratch();
  const ledger = {
    read: () => 0,
    write: () => {
      throw Object.assign(new Error('read-only filesystem'), { code: 'EROFS' });
    },
  };
  const budget = createLedgerBudget({ limit: 2, ledger });
  assert.throws(() => budget.spend(1), code('ledger_unwritable'));
  assert.equal(budget.spent, 0);
});

test('a limit lowered under the persisted spend reads as exhausted', () => {
  const path = scratch();
  createLedgerBudget({ limit: 5, ledger: createFileLedger(path) }).spend(4);
  const lowered = createLedgerBudget({ limit: 2, ledger: createFileLedger(path) });
  assert.equal(lowered.exhausted, true);
  assert.equal(lowered.remaining, 0);
  assert.equal(lowered.spend(1), false);
});

test('a refused spend leaves the recorded count alone', () => {
  const path = scratch();
  const budget = createLedgerBudget({ limit: 1, ledger: createFileLedger(path) });
  assert.equal(budget.spend(1), true);
  assert.equal(budget.spend(2), false);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).spent, 1);
});

test('the harness defers on a spent ledger instead of overspending after a restart', async () => {
  const path = scratch();
  const spent = createLedgerBudget({ limit: 1, ledger: createFileLedger(path) });
  assert.equal(spent.spend(1), true);

  const pack = await loadPack(join(packDir, 'pipe-write-coalesce'));
  const rendering = resolveRendering(createRenderings(), 'virtual', {});
  const { receipts } = runPipe({
    pack,
    events: [{ id: 'e1', key: 'a', class: 'coalescible', seq: 0, payload: { v: 1 } }],
    rendering,
    budget: createLedgerBudget({ limit: 1, ledger: createFileLedger(path) }),
  });

  const deferred = receipts.find((receipt) => receipt.action === 'defer');
  assert.ok(deferred, 'a spent ledger must defer the call, not forward it');
  assert.equal(deferred.verdict, 'BOUNDED');
  assert.equal(deferred.reason, 'budget exhausted, deferred');
  assert.equal(receipts.some((receipt) => receipt.action === 'forward'), false);
});

test('the in-memory budget is unchanged', () => {
  const budget = createBudget(1);
  assert.equal(budget.spend(1), true);
  assert.equal(budget.spend(1), false);
  assert.equal(budget.exhausted, true);
});

test('the CLI run verb honours --ledger across two processes', () => {
  const cli = join(root, 'bin', 'cli.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-cli-'));
  const path = join(dir, 'budget.json');
  const events = join(dir, 'events.json');
  writeFileSync(events, JSON.stringify([{ id: 'e1', key: 'a', class: 'coalescible', seq: 0, payload: { v: 1 } }]));

  const call = () => spawnSync(process.execPath, [
    cli, 'run',
    '--pack', join(packDir, 'pipe-write-coalesce'),
    '--events', events,
    '--budget', '1',
    '--ledger', path,
  ], { cwd: root, encoding: 'utf8' });

  const first = JSON.parse(call().stdout);
  assert.ok(first.receipts.some((receipt) => receipt.action === 'forward'), 'the first call has budget');
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).spent, 1);

  const second = JSON.parse(call().stdout);
  assert.equal(second.receipts.some((receipt) => receipt.action === 'forward'), false,
    'a second process must not find the budget fresh');
  assert.equal(second.receipts.find((receipt) => receipt.action === 'defer').reason, 'budget exhausted, deferred');
});

// A spend is an increment. Anything that is not a whole number of calls is a
// refund or a guess, and the budget is handed to every pack, so this is a door
// an extension can knock on.
test('a spend cannot be a refund, and the counter only moves up', () => {
  for (const n of [-1, -1000, 0, 0.5, NaN, Infinity, '2', null, true]) {
    const budget = createBudget(5);
    assert.throws(() => budget.spend(n), code('bad_spend'), `the in-memory budget refuses ${String(n)}`);
    assert.equal(budget.spent, 0);
  }
});

test('a refund against a file ledger refuses instead of bricking the quota', () => {
  const path = scratch();
  const budget = createLedgerBudget({ limit: 5, ledger: createFileLedger(path) });
  for (const n of [-50, 0.5, NaN]) {
    assert.throws(() => budget.spend(n), code('bad_spend'));
  }
  assert.equal(budget.spent, 0);
  assert.equal(existsSync(path), false, 'a refused spend writes nothing at all');
  assert.equal(createFileLedger(path).read(), 0, 'and the next read still starts at zero, not corrupt');
  assert.equal(budget.spend(2), true);
  assert.equal(createFileLedger(path).read(), 2);
});

test('a pack cannot refund the budget it is handed', () => {
  const pack = {
    id: 'pipe-free',
    decide: ({ budget }) => {
      budget.spend(-1000);
      return { verdict: 'HELD', action: 'forward', reason: 'free' };
    },
  };
  const events = Array.from({ length: 6 }, (_, i) => ({ id: `e${i}`, key: `k${i}`, class: 'serial', seq: i, payload: {} }));

  assert.throws(() => runPipe({
    pack,
    events,
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(2),
    tier: 'private',
  }), code('bad_spend'), 'a budget of two does not become six forwards');
});

test('a failed write leaves no temp file and no torn ledger', () => {
  const path = scratch();
  createFileLedger(path).write(4);
  const unwritable = join(path, 'nested', 'budget.json');
  assert.throws(() => createFileLedger(unwritable).write(1), code('ledger_unwritable'));
  assert.equal(readFileSync(path, 'utf8').trim(), '{"schemaVersion":1,"spent":4}');
  const dir = join(path, '..');
  assert.deepEqual(readdirSync(dir).filter((name) => name.includes('.tmp')), [], 'a failed write cleans up after itself');
});
