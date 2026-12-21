// The PHP port's own checks, for the parts the shared case files cannot reach.
//
// The case files prove the contract. They cannot prove that a lock serialises
// two processes, that a window survives a restart, or that a refused ledger is
// refused rather than reset. Those are the claims a shared-host throttle rests
// on, so they are tested here, through the interpreter the port actually uses.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const port = join(root, 'ports', 'php');

const run = (args) => spawnSync('php', args, { cwd: port, encoding: 'utf8' });

test('the PHP port passes its own checks', () => {
  const result = run([join(port, 'bin', 'selftest.php')]);
  assert.equal(result.error, undefined, 'php is not on PATH, and the port test cannot be skipped honestly');
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /SELFTEST: PASS/);
});

test('ten writers against one ledger spend exactly the limit, because the lock is real', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-ledger-'));
  const ledger = join(dir, 'ledger.json');
  const script = [
    `require ${JSON.stringify(join(port, 'src', 'bootstrap.php'))};`,
    `$ledger = new Pipestruct\\Ledger(${JSON.stringify(ledger)});`,
    "$taken = $ledger->take('subject', 5, 60000);",
    "echo $taken['allowed'] ? 'yes' : 'no';",
  ].join('\n');

  const answers = await Promise.all(Array.from({ length: 10 }, () => new Promise((resolve) => {
    const child = spawn('php', ['-r', script], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('close', (status) => resolve({ status, out, err }));
  })));

  for (const answer of answers) {
    assert.equal(answer.status, 0, answer.err);
  }
  const allowed = answers.filter((answer) => answer.out === 'yes').length;
  assert.equal(allowed, 5, `expected exactly five writers to be allowed, got ${allowed}`);

  const document = JSON.parse(readFileSync(ledger, 'utf8'));
  assert.equal(document.schemaVersion, 2);
  assert.equal(document.counters.subject.spent, 5);
  rmSync(dir, { recursive: true, force: true });
});

test('the PHP port gives a pack a budget it can spend and cannot replace', () => {
  const script = [
    `require ${JSON.stringify(join(port, 'src', 'bootstrap.php'))};`,
    '$budget = Pipestruct\\Levers::createBudget(1);',
    '$view = new Pipestruct\\BudgetView($budget);',
    "try { $view->spend = function () { return true; }; echo 'accepted'; } catch (Pipestruct\\Refusal $error) { echo $error->refusalCode; }",
    "try { $budget->spend(-1); echo 'accepted'; } catch (Pipestruct\\Refusal $error) { echo $error->refusalCode; }",
  ].join('\n');
  const result = run(['-r', script]);
  assert.equal(result.error, undefined, 'php is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'bad_spendbad_spend');
});

test('the PHP port holds a raw decision and an event key to the same contract', () => {
  const script = [
    `require ${JSON.stringify(join(port, 'src', 'bootstrap.php'))};`,
    '$rendering = Pipestruct\\Renderings::resolve(Pipestruct\\Renderings::create(), "virtual");',
    '$events = array(array("id" => "e1", "key" => "a", "class" => "read", "seq" => 0, "payload" => null));',
    '$run = function ($decided, $event = null) use ($rendering, $events) {',
    '    $pack = array("id" => "raw", "decide" => function () use ($decided) { return $decided; });',
    '    try {',
    '        Pipestruct\\Harness::runPipe($pack, $event === null ? $events : array($event), $rendering);',
    '        return "accepted";',
    '    } catch (Pipestruct\\Refusal $error) {',
    '        return $error->refusalCode;',
    '    }',
    '};',
    'echo $run(array("verdict" => "HELD", "action" => "forward", "reason" => ""));',
    'echo $run(array("verdict" => "HELD", "action" => "forward", "reason" => "r", "key" => 7));',
    'echo $run(array("verdict" => "HELD", "action" => "merge", "reason" => "r", "extra" => array("mergeMode" => "shuffle")));',
    'echo $run(array("verdict" => "HELD", "action" => "forward", "reason" => "r"), array("id" => "e2", "key" => "", "class" => "read", "seq" => 0));',
  ].join('\n');
  const result = run(['-r', script]);
  assert.equal(result.error, undefined, 'php is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'bad_decisionbad_decisionbad_decisionbad_event');
});

test('the throttle example collapses a spike to one call and then refuses', () => {
  const result = run([join(port, 'examples', 'throttle.php')]);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /the work ran 1 time\(s\) for 4 requests/);
  assert.match(result.stdout, /the work ran 3 time\(s\) for 6 requests/);
  assert.match(result.stdout, /retry after 60s/);
  assert.match(result.stdout, /the window rolls over/);
});
