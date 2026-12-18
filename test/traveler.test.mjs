import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createFabric } from '../src/fabric.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { initTraveler, loadTraveler, loadTravelerDocument, saveTraveler, travelerDocument } from '../src/traveler.mjs';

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

test('a document that cannot be read refuses instead of running unmanaged', () => {
  assert.throws(() => loadTravelerDocument(scratch('{ nope').path), code('traveler_corrupt'));
  assert.throws(() => loadTravelerDocument(scratch({ traveler: 'traveler: 2' }).path), code('traveler_corrupt'));
  assert.throws(() => loadTravelerDocument(join(tmpdir(), 'not-a-traveler-anywhere.json')), code('traveler_missing'));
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
