import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { VERSION } from '../src/verbs.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');

test('every declared version agrees with package.json', () => {
  const output = execFileSync(process.execPath, ['scripts/version.mjs', 'check'], { cwd: root, encoding: 'utf8' });
  assert.match(output, /version consistent: \d+\.\d+\.\d+/);
});

test('the runtime VERSION is the packaged version, so `--version` cannot lie', () => {
  assert.equal(VERSION, pkg.version);
});

test('the changelog has a dated section for the version that is shipping', () => {
  const section = changelog.match(new RegExp(`^## \\[${pkg.version.replaceAll('.', '\\.')}\\] - (\\d{4}-\\d{2}-\\d{2})$`, 'm'));
  assert.ok(section, `CHANGELOG.md has no dated [${pkg.version}] section`);
  assert.match(section[1], /^\d{4}-\d{2}-\d{2}$/);
});

test('Unreleased sits above the release, so the next change has somewhere to land', () => {
  const unreleased = changelog.indexOf('## [Unreleased]');
  const released = changelog.indexOf(`## [${pkg.version}]`);
  assert.ok(unreleased !== -1 && released !== -1);
  assert.ok(unreleased < released, 'the Unreleased section must be first');
});

test('the release section is not empty, because the publish ladder extracts notes from it', () => {
  const start = changelog.indexOf(`## [${pkg.version}]`);
  const rest = changelog.slice(start + 1);
  const next = rest.indexOf('\n## [');
  const body = next === -1 ? rest : rest.slice(0, next);
  assert.ok(body.replace(/^## \[.*$/m, '').trim().length > 0, 'the release notes would be empty');
});

// The lockfile repeats the root version twice, and `npm ci` installs from it.
// It sat at 0.4.0 through the 0.9.0 cut because the census never read it, so
// this asserts the copy the census now owns.
test('the lockfile carries the packaged version in both places it is written', () => {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
});
