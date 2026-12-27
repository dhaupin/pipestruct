import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// packstruct is the published manifest spec this engine implements, so the
// verdict on the shipped packs is worth pinning: `entry` is still required,
// a non-ES entry is the worker profile, and `--deep` reports it without
// importing a file Node cannot read.
let cli = null;
try {
  cli = join(dirname(require.resolve('packstruct/package.json')), 'bin/cli.mjs');
} catch {
  // A consumer install carries no devDependencies; skipping honestly is the
  // only alternative to a verdict this test cannot earn.
}

const packstruct = (args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
const probe = (name, files) => {
  const base = mkdtempSync(join(tmpdir(), 'pipestruct-packstruct-'));
  const dir = join(base, 'packs', 'public', name);
  mkdirSync(dir, { recursive: true });
  for (const [file, body] of Object.entries(files)) writeFileSync(join(dir, file), body);
  return { base, packs: join(base, 'packs') };
};

test('the shipped packs are clean under the published packstruct, shallow and deep', { skip: !cli && 'packstruct is not installed' }, () => {
  const shallow = packstruct(['lint', 'packs']);
  assert.equal(shallow.status, 0, shallow.stderr || shallow.stdout);
  assert.match(shallow.stdout, /7 pack\(s\) checked/);

  const deep = packstruct(['lint', 'packs', '--deep']);
  assert.equal(deep.status, 0, deep.stderr || deep.stdout);
  assert.match(deep.stdout, /7 pack\(s\) checked .* 6 module\(s\) probed/);
  assert.match(deep.stdout, /WARNING pipe-python-rules \[entry-foreign\]/);
});

test('the published packstruct carries the pipe profile this engine implements', { skip: !cli && 'packstruct is not installed' }, () => {
  const dir = dirname(require.resolve('packstruct/package.json'));
  const page = readFileSync(join(dir, 'profiles', 'pipe.md'), 'utf8');
  assert.match(page, /^# The pipe profile/m);
  assert.match(page, /pipestruct/);
  assert.match(page, /MUST equal the manifest `name`/);
  const worker = readFileSync(join(dir, 'profiles', 'worker.md'), 'utf8');
  assert.match(worker, /^# The worker profile/m);
  assert.match(worker, /entry-foreign/);
});

test('entry is required, and a foreign entry is the worker profile in deep', { skip: !cli && 'packstruct is not installed' }, (t) => {
  const missing = probe('pipe-no-entry', {
    'pack.json': JSON.stringify({ schemaVersion: 1, name: 'pipe-no-entry', description: 'A pack with no entry at all.', version: '0.1.0' }),
  });
  t.after(() => rmSync(missing.base, { recursive: true, force: true }));
  const shallow = packstruct(['lint', missing.packs]);
  assert.notEqual(shallow.status, 0);
  assert.match(shallow.stdout + shallow.stderr, /entry/);

  const foreign = probe('pipe-foreign', {
    'pack.json': JSON.stringify({ schemaVersion: 1, name: 'pipe-foreign', description: 'A pack decided in another runtime.', version: '0.1.0', entry: 'main.py' }),
    'worker.json': JSON.stringify({ command: ['python3', 'main.py'] }),
    'main.py': 'print("hi")\n',
  });
  t.after(() => rmSync(foreign.base, { recursive: true, force: true }));
  const shallowForeign = packstruct(['lint', foreign.packs]);
  assert.equal(shallowForeign.status, 0, shallowForeign.stderr || shallowForeign.stdout);
  assert.match(shallowForeign.stdout, /WARNING pipe-foreign \[entry-foreign\]/);

  // The worker profile split: the non-ES entry is a named warning, not an
  // import failure, and the deep pass leaves execution to the host.
  const deepForeign = packstruct(['lint', foreign.packs, '--deep']);
  assert.equal(deepForeign.status, 0, deepForeign.stderr || deepForeign.stdout);
  assert.match(deepForeign.stdout, /WARNING pipe-foreign \[entry-foreign\]/);
  assert.doesNotMatch(deepForeign.stdout + deepForeign.stderr, /entry-import/);
});
