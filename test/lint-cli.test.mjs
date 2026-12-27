import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { lintPacks } from '../src/lint.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(root, 'bin', 'cli.mjs');

const run = (...args) =>
  spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });

test('the shipped packs pass their own gate', () => {
  const result = lintPacks(join(root, 'packs'));
  assert.equal(result.ok, true, JSON.stringify(result.refusals));
  // The count is derived, not pinned: a pack landing should not edit a test.
  assert.equal(result.verdicts.length, readdirSync(join(root, 'packs', 'public')).length);
  assert.ok(result.verdicts.every((verdict) => verdict.verdict === 'HELD'));
});

test('a good manifest is accepted', () => {
  const result = lintPacks(join(root, 'test', 'fixtures', 'good', 'packs'));
  assert.equal(result.ok, true);
  assert.deepEqual(result.verdicts, [
    { pack: 'hooked-pipe', verdict: 'HELD' },
    { pack: 'valid-pipe', verdict: 'HELD' },
  ]);
});

test('a broken manifest is refused with the reasons named', () => {
  const result = lintPacks(join(root, 'test', 'fixtures', 'bad', 'packs'));
  assert.equal(result.ok, false);
  assert.equal(result.refusals.length, 1);
  const detail = result.refusals[0].detail;
  assert.match(detail, /schemaVersion must be 1/);
  assert.match(detail, /name must be kebab-case/);
  assert.match(detail, /version must be semver/);
  assert.match(detail, /entry must name an existing file/);
});

test('a tree with no manifest is refused, not silently green', () => {
  const result = lintPacks(join(root, 'docs'));
  assert.equal(result.ok, false);
});

test('the CLI exits 0 on the shipped packs', () => {
  const result = run('lint', 'packs');
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.ok, true);
  assert.equal(output.verb, 'lint');
});

test('the CLI exits 1 on a broken fixture', () => {
  const result = run('lint', 'test/fixtures/bad/packs');
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).ok, false);
});

test('the CLI exits 2 on an unknown verb', () => {
  const result = run('teleport');
  assert.equal(result.status, 2);
  assert.equal(JSON.parse(result.stderr).code, 'pipestruct_unknown_verb');
});

test('the CLI reports its version and its refusal registry', () => {
  const version = run('version');
  assert.equal(version.status, 0);
  // The packaged version, not a literal: a release bump must not need a test edit.
  const { version: packaged } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(JSON.parse(version.stdout).version, packaged);

  const refusals = run('refusals');
  assert.equal(refusals.status, 0);
  assert.ok(JSON.parse(refusals.stdout).codes.includes('unarmed_rendering'));
});

test('a symlinked entry that leaves the pack is refused by lint too', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-lint-'));
  const packDir = join(dir, 'packs', 'public', 'escape-pipe');
  mkdirSync(packDir, { recursive: true });
  writeFileSync(join(packDir, 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'escape-pipe',
    description: 'A pack whose entry is a link outside its own directory.',
    version: '0.1.0',
    entry: 'index.mjs',
  }));
  const outside = join(dir, 'outside.mjs');
  writeFileSync(outside, "export default { id: 'escape-pipe', decide: () => ({ verdict: 'HELD' }) };\n");
  symlinkSync(outside, join(packDir, 'index.mjs'));
  try {
    const result = lintPacks(join(dir, 'packs'));
    assert.equal(result.ok, false);
    assert.match(result.refusals[0].detail, /entry must stay inside the pack directory/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a worker pack is checked by the declaration beside its manifest', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-lint-worker-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const packDir = join(dir, 'packs', 'public', 'worker-pipe');
  mkdirSync(packDir, { recursive: true });
  writeFileSync(join(packDir, 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'worker-pipe',
    description: 'A pack whose decision is made by a child process.',
    version: '0.1.0',
    entry: 'worker.py',
  }));
  writeFileSync(join(packDir, 'worker.py'), 'print("decided elsewhere")\n');
  writeFileSync(join(packDir, 'worker.json'), JSON.stringify({ command: ['python3', 'worker.py'] }));

  const clean = lintPacks(join(dir, 'packs'));
  assert.equal(clean.ok, true, JSON.stringify(clean.refusals));
  assert.deepEqual(clean.verdicts, [{ pack: 'worker-pipe', verdict: 'HELD' }]);

  // A worker declaration the runner would refuse is a refusal here too. One
  // reader for the gate and the runner is the only way the report stays true.
  writeFileSync(join(packDir, 'worker.json'), JSON.stringify({ command: [] }));
  const broken = lintPacks(join(dir, 'packs'));
  assert.equal(broken.ok, false);
  assert.match(broken.refusals[0].detail, /worker.json is not usable/);
});

test('a foreign entry that is not a regular file is refused by the lint', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-lint-entry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const packDir = join(dir, 'packs', 'public', 'directory-pipe');
  mkdirSync(join(packDir, 'worker.py'), { recursive: true });
  writeFileSync(join(packDir, 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'directory-pipe',
    description: 'A pack whose entry is a directory rather than a program.',
    version: '1.0.0',
    entry: 'worker.py',
  }));
  writeFileSync(join(packDir, 'worker.json'), JSON.stringify({ command: ['python3', 'worker.py'] }));

  const result = lintPacks(join(dir, 'packs'));
  assert.equal(result.ok, false);
  assert.match(result.refusals[0].detail, /entry must name a regular file/);
});

test('a foreign entry without a worker declaration is still not a module', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-lint-foreign-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const packDir = join(dir, 'packs', 'public', 'foreign-pipe');
  mkdirSync(packDir, { recursive: true });
  writeFileSync(join(packDir, 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'foreign-pipe',
    description: 'A pack with a foreign entry and no declared child.',
    version: '0.1.0',
    entry: 'worker.py',
  }));
  writeFileSync(join(packDir, 'worker.py'), 'print("nobody declared who runs this")\n');
  const result = lintPacks(join(dir, 'packs'));
  assert.equal(result.ok, false);
  assert.match(result.refusals[0].detail, /not an ES module file/);
});

test('a pack.json that is a directory is a refusal, not an invisible pack', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-lint-manifest-dir-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const good = join(dir, 'packs', 'public', 'good-pack');
  mkdirSync(good, { recursive: true });
  writeFileSync(join(good, 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'good-pack',
    description: 'A normal pack beside the malformed directory.',
    version: '1.0.0',
    entry: 'index.mjs',
  }));
  writeFileSync(join(good, 'index.mjs'), 'export default { id: "good-pack", decide: () => ({}) };\n');
  mkdirSync(join(dir, 'packs', 'public', 'dir-manifest', 'pack.json'), { recursive: true });

  const result = lintPacks(join(dir, 'packs'));
  assert.equal(result.ok, false);
  assert.ok(result.refusals.some((refusal) => /dir-manifest/.test(refusal.detail)), JSON.stringify(result.refusals));
});

test('a dangling linked pack is a finding, not a clean tree', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-lint-link-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'packs', 'public'), { recursive: true });
  try {
    symlinkSync(join(dir, 'missing'), join(dir, 'packs', 'public', 'gone'));
  } catch {
    t.skip('symlinks are not available');
    return;
  }
  const result = lintPacks(join(dir, 'packs'));
  assert.equal(result.ok, false);
  assert.ok(result.refusals.some((refusal) => /link to nothing/.test(refusal.detail)));
});
