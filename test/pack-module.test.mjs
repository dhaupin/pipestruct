import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadPack } from '../src/packs.mjs';
import { runWorker } from '../src/worker.mjs';
import { lintPacks } from '../src/lint.mjs';
import { PipeRefusal } from '../src/refusals.mjs';

// A pack entry is an ES module, and Node decides what a .js file is by the
// nearest package.json. A .js entry in a CommonJS tree used to throw a
// SyntaxError out of the import, which the CLI could only report as an engine
// bug (exit 70) on a file the caller named. The guard names the .mjs fix.
const PIPE = "export default { id: 'pipe-tmp', decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; } };\n";
const refuses = (fn, code) => assert.throws(fn, (error) => error instanceof PipeRefusal && error.code === code);
const refusesAsync = (fn, code) => assert.rejects(fn, (error) => error instanceof PipeRefusal && error.code === code);

function tree(t, { entry, type }) {
  const root = mkdtempSync(join(tmpdir(), 'pipestruct-pack-module-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (type) writeFileSync(join(root, 'package.json'), JSON.stringify({ type }));
  const dir = join(root, 'my-packs', 'public', 'pipe-tmp');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'pack.json'),
    JSON.stringify({ schemaVersion: 1, name: 'pipe-tmp', description: 'A fixture pack for the module entry.', version: '0.1.0', entry }),
  );
  writeFileSync(join(dir, entry), PIPE);
  return dir;
}

test('a .js entry in a CommonJS tree is refused with the .mjs fix', async (t) => {
  const dir = tree(t, { entry: 'index.js', type: 'commonjs' });
  await assert.rejects(
    loadPack(dir),
    (error) => error instanceof PipeRefusal && error.code === 'bad_manifest' && /\.mjs/.test(error.detail),
  );
  refuses(() => runWorker({ packDir: dir, events: [] }), 'bad_manifest');
});

test('a .mjs entry loads whatever the project says', async (t) => {
  const dir = tree(t, { entry: 'index.mjs' });
  const pack = await loadPack(dir);
  assert.equal(pack.id, 'pipe-tmp');
});

test('a .js entry inside a type module package loads', async (t) => {
  const dir = tree(t, { entry: 'index.js', type: 'module' });
  const pack = await loadPack(dir);
  assert.equal(pack.id, 'pipe-tmp');
});

test('a .cjs entry is refused, because a pack is an ES module', async (t) => {
  const dir = tree(t, { entry: 'index.cjs' });
  await refusesAsync(loadPack(dir), 'bad_manifest');
});

test('a package whose type is not a Node module type is refused, not left to the import', async (t) => {
  const dir = tree(t, { entry: 'index.js', type: 'modul' });
  await refusesAsync(loadPack(dir), 'bad_manifest');
});

test('lint refuses the entry the loader refuses, so a clean report cannot lie', (t) => {
  const dir = tree(t, { entry: 'index.js', type: 'commonjs' });
  const report = lintPacks(join(dir, '..', '..'));
  assert.equal(report.ok, false);
  assert.ok(
    report.refusals.some((refusal) => refusal.code === 'pipestruct_bad_manifest' && /\.mjs/.test(refusal.detail)),
    'lint reported a clean tree for a pack the loader will not start',
  );
});
