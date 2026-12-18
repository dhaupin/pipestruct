// The throttle over real HTTP, in a real process, with real concurrency.
//
// The unit checks prove the ledger moves. They cannot prove that a spike of
// simultaneous requests does the work once, because that is a property of the
// process boundary and the lock, not of a function call. So this test starts a
// server, fires the spike, and counts what the work actually did.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const port = join(root, 'ports', 'php');
const serve = join(port, 'bin', 'serve.php');

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer();
  probe.on('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port: chosen } = probe.address();
    probe.close(() => resolve(chosen));
  });
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function start(env) {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-http-'));
  const ledger = join(dir, 'ledger.json');
  const chosen = await freePort();
  const child = spawn('php', ['-S', `127.0.0.1:${chosen}`, serve], {
    cwd: port,
    env: {
      ...process.env,
      PHP_CLI_SERVER_WORKERS: '4',
      PIPESTRUCT_LEDGER: ledger,
      PIPESTRUCT_ALLOW_RESET: '1',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  child.stdout.on('data', (chunk) => logs.push(String(chunk)));
  child.stderr.on('data', (chunk) => logs.push(String(chunk)));

  const base = `http://127.0.0.1:${chosen}`;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) {
        return { base, child, dir, ledger, logs };
      }
    } catch {
      // not up yet
    }
    await sleep(50);
  }
  child.kill('SIGKILL');
  throw new Error(`the harness never answered\n${logs.join('')}`);
}

const refusalLines = (ledger) => {
  const path = `${ledger}.refusals`;
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
};

const workCount = (ledger) => {
  const path = `${ledger}.work`;
  if (!existsSync(path)) return 0;
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).length;
};

test('a spike of five simultaneous requests does the work once', async () => {
  const server = await start({ PIPESTRUCT_LIMIT: '10', PIPESTRUCT_DEBOUNCE_MS: '5000', PIPESTRUCT_WORK_MS: '60' });
  try {
    const responses = await Promise.all(Array.from({ length: 5 }, () => fetch(`${server.base}/tickets?event=42`, {
      headers: { 'X-Subject': 'visitor-1' },
    })));
    const bodies = await Promise.all(responses.map((response) => response.json()));
    const outcomes = bodies.map((body) => body.outcome);

    assert.equal(workCount(server.ledger), 1, `the work ran ${workCount(server.ledger)} times for five requests`);
    // Served answers are not evidence, so the log stays empty when everything
    // that arrived was answered.
    assert.deepEqual(refusalLines(server.ledger), [], 'a served request wrote to the refusal log');
    assert.equal(outcomes.filter((outcome) => outcome === 'forwarded').length, 1, outcomes.join(','));
    assert.equal(outcomes.filter((outcome) => outcome === 'served-from-cache').length, 4, outcomes.join(','));
    assert.ok(responses.every((response) => response.status === 200));
  } finally {
    server.child.kill('SIGKILL');
    rmSync(server.dir, { recursive: true, force: true });
  }
});

test('a subject over its window is refused with a retry hint', async () => {
  const server = await start({ PIPESTRUCT_LIMIT: '3', PIPESTRUCT_DEBOUNCE_MS: '5000', PIPESTRUCT_WORK_MS: '5' });
  try {
    const statuses = [];
    let retryAfter = null;
    for (let index = 0; index < 5; index += 1) {
      const response = await fetch(`${server.base}/tickets?event=${index}`, { headers: { 'X-Subject': 'scraper-1' } });
      statuses.push(response.status);
      if (response.status === 429) {
        retryAfter = response.headers.get('retry-after');
      }
      await response.text();
    }

    assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
    assert.ok(retryAfter !== null && Number(retryAfter) > 0, `retry-after was ${retryAfter}`);
    assert.equal(workCount(server.ledger), 3);

    const logged = refusalLines(server.ledger);
    assert.equal(logged.length, 2, `expected two refusals in the log, got ${logged.length}`);
    for (const line of logged) {
      assert.equal(line.outcome, 'refused');
      assert.equal(line.action, 'drop');
      assert.equal(line.payload, undefined, 'the log carried a payload');
    }
  } finally {
    server.child.kill('SIGKILL');
    rmSync(server.dir, { recursive: true, force: true });
  }
});

test('one ledger holds two route classes without their windows colliding', async () => {
  const server = await start({ PIPESTRUCT_LIMIT: '1', PIPESTRUCT_DEBOUNCE_MS: '5000', PIPESTRUCT_WORK_MS: '5' });
  try {
    // The subject names the class, so a cart request and a page view are
    // separate windows over the same document. This is how a plugin keeps a
    // shopper's cart from being throttled by their browsing.
    const page = await fetch(`${server.base}/tickets?event=42`, { headers: { 'X-Subject': 'read:1.2.3.4' } });
    const cart = await fetch(`${server.base}/cart`, { headers: { 'X-Subject': 'cart:1.2.3.4' } });
    assert.equal(page.status, 200);
    assert.equal(cart.status, 200);

    const pageAgain = await fetch(`${server.base}/tickets?event=42`, { headers: { 'X-Subject': 'read:1.2.3.4' } });
    const cartAgain = await fetch(`${server.base}/cart`, { headers: { 'X-Subject': 'cart:1.2.3.4' } });
    assert.equal(pageAgain.status, 429);
    assert.equal(cartAgain.status, 429);
  } finally {
    server.child.kill('SIGKILL');
    rmSync(server.dir, { recursive: true, force: true });
  }
});

test('the harness refuses a corrupt ledger rather than counting from zero', async () => {
  const server = await start({ PIPESTRUCT_LIMIT: '3' });
  try {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(server.ledger, '{"schemaVersion":1,"spent":9}');
    const response = await fetch(`${server.base}/tickets?event=42`, { headers: { 'X-Subject': 'visitor-1' } });
    assert.equal(response.status, 500);
    const body = await response.text();
    assert.match(body, /ledger_corrupt/);
  } finally {
    server.child.kill('SIGKILL');
    rmSync(server.dir, { recursive: true, force: true });
  }
});
