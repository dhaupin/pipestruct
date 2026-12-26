import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, renameSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createFabric } from '../src/fabric.mjs';
import { decision } from '../src/contract.mjs';
import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { initTraveler, loadTraveler, loadTravelerDocument, saveTraveler, travelerDocument, watchTraveler } from '../src/traveler.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(root, 'bin', 'cli.mjs');
const packDir = join(root, 'packs', 'public', 'pipe-write-coalesce');
const code = (name) => (error) => error instanceof PipeRefusal && error.code === name;

const registry = {
  objects: [{ kind: 'pipe', id: 'pipe-write-coalesce' }],
  groups: [{ id: 'tenant-a', permissions: ['decide'], objects: ['pipe:pipe-write-coalesce'] }],
};

const document = (overrides = {}) => ({
  traveler: 'traveler: 1',
  id: 'tenant-a',
  layer: 'packs',
  groups: ['tenant-a'],
  registry,
  ...overrides,
});

const scratch = (contents) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-traveler-'));
  const path = join(dir, 'traveler.json');
  writeFileSync(path, typeof contents === 'string' ? contents : JSON.stringify(contents));
  return { dir, path };
};

const runCli = (travelerPath) => spawnSync(process.execPath, [
  cli, 'run',
  '--pack', packDir,
  '--events', join(scratchEvents(), 'events.json'),
  '--traveler', travelerPath,
], { cwd: root, encoding: 'utf8' });

let eventsPath = null;
function scratchEvents() {
  if (eventsPath) return eventsPath;
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-events-'));
  writeFileSync(join(dir, 'events.json'), JSON.stringify([
    { id: 'e1', key: 'a', class: 'coalescible', seq: 0, payload: { v: 1 } },
  ]));
  eventsPath = dir;
  return dir;
}

test('a malformed traveler document is named without a TypeError', () => {
  const wrong = scratch({ traveler: { toString: 'x' } });
  assert.throws(() => loadTravelerDocument(wrong.path), code('traveler_corrupt'));
  const revoked = scratch({ traveler: 'traveler: 1', revoked: true, id: { toString: 'x' }, registry: {} });
  assert.throws(
    () => loadTravelerDocument(revoked.path),
    (error) => code('revoked')(error) && /"toString"/.test(error.detail),
  );
  assert.throws(
    () => travelerDocument(
      { id: 'tenant-a', layer: 'packs', groups: [] },
      { registry, revoked: { toString: 'x' } },
    ),
    code('schema_violation'),
  );
});

test('a guard clock that does not return a number is refused, not subtracted', () => {
  const guard = watchTraveler({
    traveler: { id: 'tenant-a', layer: 'packs', permissions: [], objects: [] },
    path: join(tmpdir(), 'not-read-because-the-clock-is-wrong.json'),
    intervalMs: 0,
    clock: () => Symbol('now'),
  });
  assert.throws(guard, (error) => code('bad_usage')(error) && /Symbol\(now\)/.test(error.detail));
});

test('a traveler document round trips into the same traveler', () => {
  const { fabric, traveler } = initTraveler(document());
  assert.equal(traveler.id, 'tenant-a');
  assert.equal(traveler.layer, 'packs');
  assert.deepEqual([...traveler.permissions], ['decide']);
  assert.equal(traveler.may('decide', 'pipe:pipe-write-coalesce'), true);

  const path = join(scratch(document()).dir, 'written.json');
  saveTraveler(path, travelerDocument(traveler, { registry }));
  const loaded = loadTraveler(path);
  assert.equal(loaded.traveler.id, 'tenant-a');
  assert.deepEqual(loadTravelerDocument(path).groups, ['tenant-a']);
  assert.ok(fabric);
});

test('two processes name the same tenant, because the tenant is the file', () => {
  const { path } = scratch(document());
  const first = runCli(path);
  const second = runCli(path);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(second.status, 0, second.stderr);

  const consumer = (result) => JSON.parse(result.stdout).receipts[0].attribution.consumer;
  assert.equal(consumer(first), 'tenant-a');
  assert.equal(consumer(second), 'tenant-a', 'a restart must not rename the tenant');
  assert.equal(JSON.parse(second.stdout).receipts[0].attribution.capability, 'pipe:pipe-write-coalesce');
});

test('without a document the pipe is the consumer, and that is not a tenant', () => {
  const result = spawnSync(process.execPath, [
    cli, 'run',
    '--pack', packDir,
    '--events', join(scratchEvents(), 'events.json'),
  ], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).receipts[0].attribution.consumer, 'pipe-write-coalesce');
});

test('a revoked document refuses at load, before anything decides', () => {
  const { path } = scratch(document({ revoked: true }));
  assert.throws(() => loadTraveler(path), code('revoked'));
  const result = runCli(path);
  assert.equal(result.status, 2);
  assert.equal(JSON.parse(result.stderr).code, 'pipestruct_revoked');
});

test('a revocation flag that is not a boolean is corrupt, not ignored', () => {
  for (const revoked of [1, 'true', {}, []]) {
    assert.throws(
      () => loadTravelerDocument(scratch(document({ revoked })).path),
      code('traveler_corrupt'),
      `revoked ${JSON.stringify(revoked)} should not load as a live traveler`,
    );
  }
});

test('a traveler document path that cannot be written is a refusal', () => {
  const { traveler } = initTraveler(document());
  const path = join(tmpdir(), `pipestruct-no-such-dir-${process.pid}`, 'traveler.json');
  assert.throws(() => saveTraveler(path, travelerDocument(traveler, { registry })), code('bad_usage'));
});

test('a document that cannot be read refuses instead of running unmanaged', () => {
  assert.throws(() => loadTravelerDocument(scratch('{ nope').path), code('traveler_corrupt'));
  assert.throws(() => loadTravelerDocument(scratch({ traveler: 'traveler: 2' }).path), code('traveler_corrupt'));
  assert.throws(() => loadTravelerDocument(join(tmpdir(), 'not-a-traveler-anywhere.json')), code('traveler_missing'));
  assert.throws(() => loadTravelerDocument(null), code('bad_usage'));
  assert.throws(() => saveTraveler(join(tmpdir(), 'traveler.json'), { toJSON: () => undefined }), code('schema_violation'));
});

test('a document cannot grant more than its layer holds', () => {
  const overreaching = document({
    registry: {
      objects: [{ kind: 'pipe', id: 'pipe-write-coalesce' }],
      groups: [{ id: 'tenant-a', permissions: ['dial'], objects: ['pipe:pipe-write-coalesce'] }],
    },
  });
  assert.throws(() => initTraveler(overreaching), code('layer_permission'));
});

test('a traveler without the pipe in its reach is refused at run time', () => {
  const narrow = document({
    registry: {
      objects: [{ kind: 'pipe', id: 'pipe-write-coalesce' }, { kind: 'pipe', id: 'some-other-pipe' }],
      groups: [{ id: 'tenant-a', permissions: ['decide'], objects: ['pipe:some-other-pipe'] }],
    },
  });
  const { path } = scratch(narrow);
  const result = runCli(path);
  assert.equal(result.status, 2);
  assert.equal(JSON.parse(result.stderr).code, 'pipestruct_not_granted');
});

test('the fabric refuses a traveler whose group is missing from the registry', () => {
  const fabric = createFabric().load({ document: registry });
  assert.throws(() => fabric.init({ id: 'tenant-b', layer: 'packs', groups: ['tenant-z'] }), code('unknown_group'));
});

const events = [
  { id: 'e1', key: 'a', class: 'coalescible', seq: 0, payload: { v: 1 } },
  { id: 'e2', key: 'b', class: 'coalescible', seq: 1, payload: { v: 2 } },
];

const runUnder = (path, mutateAfterFirst) => {
  const { fabric, traveler } = loadTraveler(path);
  let decisions = 0;
  const pack = {
    id: 'pipe-write-coalesce',
    decide: () => {
      decisions += 1;
      if (decisions === 1) mutateAfterFirst();
      return decision({ verdict: 'HELD', action: 'forward', reason: 'clean' });
    },
  };
  const attempt = () => runPipe({
    pack,
    events,
    rendering: resolveRendering(createRenderings(), 'virtual', {}),
    budget: createBudget(10),
    fabric,
    traveler,
    guard: watchTraveler({ traveler, path, intervalMs: 0 }),
  });
  return { attempt, decisions: () => decisions };
};

test('a document revoked mid-run stops the next decision, not the next restart', () => {
  const { path } = scratch(document());
  const run = runUnder(path, () => writeFileSync(path, JSON.stringify(document({ revoked: true }), null, 2)));
  assert.throws(run.attempt, code('revoked'));
  assert.equal(run.decisions(), 1, 'the second event must not reach the pack');
});

test('a document that takes a permission away stops the run instead of being ignored', () => {
  const { path } = scratch(document());
  const narrowed = document({
    registry: {
      objects: [{ kind: 'pipe', id: 'pipe-write-coalesce' }],
      groups: [{ id: 'tenant-a', permissions: [], objects: ['pipe:pipe-write-coalesce'] }],
    },
  });
  const run = runUnder(path, () => writeFileSync(path, JSON.stringify(narrowed, null, 2)));
  assert.throws(run.attempt, code('not_granted'));
  assert.equal(run.decisions(), 1);
});

test('a document that renames the traveler cannot be adopted mid-run', () => {
  const { path } = scratch(document());
  const run = runUnder(path, () => writeFileSync(path, JSON.stringify(document({ id: 'tenant-b' }), null, 2)));
  assert.throws(run.attempt, code('revoked'));
  assert.equal(run.decisions(), 1);
});

test('an unchanged document costs nothing and lets the run finish', () => {
  const { path } = scratch(document());
  const run = runUnder(path, () => {});
  const result = run.attempt();
  assert.equal(run.decisions(), 2);
  assert.equal(result.receipts.length, 2);
  assert.ok(result.receipts.every((item) => item.attribution.consumer === 'tenant-a'));
});

test('a guard reads the traveler permissions once, so a getter cannot hide a revoked grant', () => {
  const { path } = scratch(document());
  let reads = 0;
  const traveler = {
    id: 'tenant-a',
    layer: 'packs',
    objects: ['pipe:pipe-write-coalesce'],
    get permissions() {
      reads += 1;
      return reads === 1 ? ['decide', 'dial'] : ['decide'];
    },
  };
  const guard = watchTraveler({ traveler, path, intervalMs: 0 });
  assert.throws(guard, code('not_granted'));
  assert.equal(reads, 1);
});

test('a document the guard cannot read is refused every time, not just once', () => {
  const { path } = scratch(document());
  const { traveler } = loadTraveler(path);
  const guard = watchTraveler({ traveler, path, intervalMs: 0 });

  guard();
  writeFileSync(path, '{ this is not json');

  assert.throws(guard, code('traveler_corrupt'));
  assert.throws(guard, code('traveler_corrupt'), 'one failed read must not disarm the guard');
  assert.throws(guard, code('traveler_corrupt'));

  writeFileSync(path, JSON.stringify(document()));
  guard();
});

test('a replacement that keeps the size and restores the mtime is still a change', () => {
  const { dir, path } = scratch(document());
  const stamp = new Date(1_700_000_000_000);
  utimesSync(path, stamp, stamp);

  const { traveler } = loadTraveler(path);
  const guard = watchTraveler({ traveler, path, intervalMs: 0 });
  guard();
  const before = statSync(path);

  // A rename over the document keeps the size and the mtime the same and
  // still replaces what the guard is reading, which is why the stamp carries
  // the inode and the ctime as well.
  const next = join(dir, 'next.json');
  writeFileSync(next, JSON.stringify(document({ id: 'tenant-b' })));
  utimesSync(next, stamp, stamp);
  renameSync(next, path);

  const after = statSync(path);
  assert.equal(after.size, before.size);
  assert.equal(after.mtimeMs, before.mtimeMs);
  assert.notEqual(after.ino, before.ino);
  assert.throws(guard, code('revoked'));
});

// A traveler document is a file, and a file arrives malformed. Every other
// malformation in this document is refused by name; a group whose lists are
// null reached a `for...of` and left as a TypeError, which is a stack trace
// where the caller was promised a refusal code.
test('a traveler document with a group that is not a list is refused, not a crash', () => {
  const broken = [
    { groups: [{ id: 'tenant-a', permissions: null, objects: ['pipe:pipe-write-coalesce'] }] },
    { groups: [{ id: 'tenant-a', permissions: ['decide'], objects: null }] },
    { groups: [{ id: 'tenant-a', permissions: ['decide'], objects: ['pipe:pipe-write-coalesce'], includes: null }] },
    { schemas: [{ id: 'pack', required: null }] },
    { schemas: [{ id: 'pack', fields: null }] },
    { groups: {} },
    { objects: 'pipe' },
  ];
  for (const registryOverride of broken) {
    const doc = document({ registry: { ...registry, ...registryOverride } });
    assert.throws(() => initTraveler(doc), code('schema_violation'),
      `${JSON.stringify(registryOverride)} should be a schema_violation`);
  }
});

test('a traveler document whose group list is not a list is refused, not a crash', () => {
  assert.throws(() => initTraveler(document({ groups: null })), code('schema_violation'));
});


test('a document or a guard that is not shaped is refused by name, not destructured', () => {
  const { path } = scratch(document());
  const { traveler } = loadTraveler(path);

  assert.throws(() => travelerDocument({ id: 'tenant-a' }), code('schema_violation'));
  assert.throws(() => travelerDocument(traveler, { registry: [] }), code('schema_violation'));
  assert.throws(() => initTraveler(null), code('schema_violation'));
  assert.throws(() => initTraveler(document({ registry: [] })), code('schema_violation'));
  assert.throws(() => watchTraveler({ traveler: { id: 'x' }, path }), code('unknown_traveler'));
  assert.throws(() => watchTraveler({ traveler, path: '' }), code('bad_usage'));
  assert.throws(() => watchTraveler({ traveler, path, intervalMs: 'soon' }), code('bad_usage'));
  assert.throws(() => watchTraveler({ traveler, path, clock: 5 }), code('bad_usage'));
});

test('a traveler document that is not a regular file is refused, not read', () => {
  if (!existsSync('/dev/zero')) return;
  assert.throws(() => loadTravelerDocument('/dev/zero'), code('traveler_corrupt'));
});

test('a guard clock that throws is bad_usage, not a stack', () => {
  const guard = watchTraveler({
    traveler: { id: 'tenant-a', layer: 'packs', permissions: [], objects: [] },
    path: join(tmpdir(), 'not-read-because-the-clock-throws.json'),
    intervalMs: 0,
    clock: () => { throw new Error('boom'); },
  });
  assert.throws(guard, code('bad_usage'));
});
