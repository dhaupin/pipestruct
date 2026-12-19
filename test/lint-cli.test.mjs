import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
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
