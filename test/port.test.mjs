import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { packFromTable } from '../src/table.mjs';

// The port is the proof that the cases are a contract rather than a description
// of this engine, so this test runs the Python implementation over the same
// files and compares its report with what the files say. A skip is only honest
// when the case names a JavaScript pack, and the counts are derived from the
// case directory rather than pinned, so adding a case cannot quietly leave the
// port behind.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const caseDir = join(root, 'spec', 'conformance', 'cases');
const portDir = join(root, 'ports', 'python');

const cases = readdirSync(caseDir)
  .filter((name) => name.endsWith('.json'))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(caseDir, name), 'utf8')));

const tableCases = cases.filter((item) => typeof item.given.pack === 'object');
const moduleCases = cases.filter((item) => typeof item.given.pack === 'string');

// A silent skip would be the vacuous green this repository refuses, so a
// missing interpreter is a failure with the fix in the message.
const port = (...args) => {
  const result = spawnSync('python3', ['-m', 'pipestruct', ...args], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH, and the port test cannot be skipped honestly');
  return result;
};

test('the port and this engine read the same case files', () => {
  assert.ok(tableCases.length >= 5, `expected at least five table cases, found ${tableCases.length}`);
  assert.ok(moduleCases.length > 0, 'expected at least one module-pack case for the skip report to name');
});

test('the Python port passes every table case and skips only the module packs', (t) => {
  const result = port('conformance', caseDir);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const report = JSON.parse(result.stdout);

  assert.deepEqual(report.failed, [], 'the port disagreed with a case');
  assert.equal(report.passed, tableCases.length, 'the port should pass every table case');
  assert.deepEqual(
    report.skipped.map((item) => item.id).sort(),
    moduleCases.map((item) => item.id).sort(),
    'the skip report should name exactly the module-pack cases',
  );
  t.diagnostic(`port: ${report.passed} passed, ${report.skipped.length} skipped (module packs)`);
});

test('the port and this engine produce the same receipts, field for field', () => {
  const spec = {
    id: 'parity-demo',
    fallback: { verdict: 'HELD', action: 'forward', reason: 'no rule for this event' },
    rules: [
      { when: { class: 'coalescible' }, then: { verdict: 'HELD', action: 'merge', reason: 'writes merge' } },
      { when: { class: 'serial' }, then: { verdict: 'BOUNDED', action: 'forward', reason: 'serial is paced' } },
    ],
  };
  const events = [
    { id: 'e1', key: 'a', class: 'coalescible', seq: 0, payload: { v: 1 } },
    { id: 'e2', key: 'a', class: 'coalescible', seq: 1, payload: { v: 2 } },
    { id: 'e3', key: 'b', class: 'serial', seq: 2, payload: { v: 3 } },
  ];

  const here = runPipe({
    pack: packFromTable(spec),
    events,
    rendering: resolveRendering(createRenderings(), 'virtual', {}),
    budget: createBudget(2),
  }).receipts;

  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-port-'));
  const packPath = join(dir, 'pack.json');
  const eventsPath = join(dir, 'events.json');
  writeFileSync(packPath, JSON.stringify(spec));
  writeFileSync(eventsPath, JSON.stringify(events));
  const result = port('run', '--pack', packPath, '--events', eventsPath, '--budget', '2');
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  // The whole receipt, not a field list: attribution, clock and outcome are
  // exactly the parts a port is most likely to get subtly wrong.
  assert.deepEqual(JSON.parse(result.stdout).receipts, here);
});

// A spend is an increment in both implementations, or the quota is not a quota.
// The engine refuses the same inputs with the same code, so the port is checked
// rather than assumed.
test('the port refuses a spend that is not a whole number of calls, with the same code', () => {
  const script = `
import json, tempfile
from pipestruct.levers import create_budget
from pipestruct.ledger import FileLedger, create_ledger_budget
from pipestruct.refusals import Refusal

out = []
for n in [-1, 0, 0.5, True]:
    try:
        create_budget(5).spend(n)
        out.append(["accepted", repr(n)])
    except Refusal as error:
        out.append([error.code, repr(n)])
budget = create_ledger_budget(5, FileLedger(tempfile.mkdtemp() + "/budget.json"))
for n in [-50, 0.5]:
    try:
        budget.spend(n)
        out.append(["accepted", repr(n)])
    except Refusal as error:
        out.append([error.code, repr(n)])
print(json.dumps(out))
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  const codes = JSON.parse(result.stdout).map(([code]) => code);
  assert.deepEqual(codes, ['bad_spend', 'bad_spend', 'bad_spend', 'bad_spend', 'bad_spend', 'bad_spend']);
});

// The decision door is the same in both implementations, or a raw decision is
// refused in one and recorded in the other.
test('the port refuses a raw decision the contract does not allow, with the same codes', () => {
  const script = `
import json
from pipestruct.contract import assert_decision
from pipestruct.refusals import Refusal

out = []
for decided in [
    {"verdict": "MAYBE", "action": "forward", "reason": "x"},
    {"verdict": "HELD", "action": "teleport", "reason": "x"},
    {"verdict": "HELD", "action": "forward"},
    {"verdict": "HELD", "action": "forward", "reason": "x", "extra": {"mergeMode": "append"}},
]:
    try:
        assert_decision(decided)
        out.append("accepted")
    except Refusal as error:
        out.append(error.code)
print(json.dumps(out))
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), ['unknown_verdict', 'unknown_action', 'bad_decision', 'bad_decision']);
});
