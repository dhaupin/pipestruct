import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadPack } from '../src/packs.mjs';
import { runWorker } from '../src/worker.mjs';
import { lintPacks } from '../src/lint.mjs';
import { moduleEntryProblem } from '../src/surface.mjs';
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

test('a pack whose id is not a string is bad_pack, not a TypeError', async (t) => {
  const dir = tree(t, { entry: 'index.mjs' });
  writeFileSync(
    join(dir, 'index.mjs'),
    "export default { id: Symbol('other'), decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; } };\n",
  );
  await assert.rejects(
    loadPack(dir),
    (error) => error instanceof PipeRefusal && error.code === 'bad_pack' && /Symbol\(other\)/.test(error.detail),
  );
});

test('a pack entry that does not parse is bad_pack, not an engine error', async (t) => {
  const dir = tree(t, { entry: 'index.mjs' });
  writeFileSync(join(dir, 'index.mjs'), 'export default {\n');
  await assert.rejects(
    loadPack(dir),
    (error) => error instanceof PipeRefusal && error.code === 'bad_pack' && /could not be imported/.test(error.detail),
  );
});

test('a pack entry whose fields cannot be read is bad_pack, not a stack', async (t) => {
  for (const field of ['id', 'hooks']) {
    const dir = tree(t, { entry: 'index.mjs' });
    writeFileSync(
      join(dir, 'index.mjs'),
      `export default { id: 'pipe-tmp', get ${field}() { throw new Error('boom'); }, decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; } };\n`,
    );
    await assert.rejects(
      loadPack(dir),
      (error) => error instanceof PipeRefusal && error.code === 'bad_pack' && /boom/.test(error.detail),
      field,
    );
  }
});

test('a hook table is read once, so a stateful getter cannot change after the gate', async (t) => {
  const dir = tree(t, { entry: 'index.mjs' });
  writeFileSync(
    join(dir, 'index.mjs'),
    `let reads = 0;
const hooks = {};
Object.defineProperty(hooks, 'afterDecide', {
  enumerable: true,
  get() {
    reads += 1;
    if (reads > 1) throw new Error('second read');
    return () => {};
  },
});
export default { id: 'pipe-tmp', hooks, decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; } };
`,
  );
  const pack = await loadPack(dir);
  assert.equal(typeof pack.hooks.afterDecide, 'function');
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

test('a manifest that is null, nameless or carries a bad hook declaration is refused before the import', async (t) => {
  const dir = tree(t, { entry: 'index.mjs' });
  const manifestPath = join(dir, 'pack.json');
  const write = (manifest) => writeFileSync(manifestPath, JSON.stringify(manifest));

  writeFileSync(manifestPath, 'null');
  await refusesAsync(loadPack(dir), 'bad_manifest');

  write({ schemaVersion: 1, entry: 'index.mjs' });
  await refusesAsync(loadPack(dir), 'bad_manifest');

  write({ schemaVersion: 1, name: 'pipe-tmp', entry: 'index.mjs', hooks: null });
  await refusesAsync(loadPack(dir), 'hook_capability');

  write({ schemaVersion: 1, name: 'pipe-tmp', entry: 'index.mjs', hooks: { onReceipt: 'hook' } });
  await refusesAsync(loadPack(dir), 'unknown_hook');

  write({ schemaVersion: 1, name: 'pipe-tmp', entry: 'index.mjs', hooks: { afterDecide: '' } });
  await refusesAsync(loadPack(dir), 'hook_capability');
});

test('a worker manifest that is null is a bad_pack, and its budget of time is checked', async (t) => {
  const dir = tree(t, { entry: 'index.mjs' });
  writeFileSync(join(dir, 'pack.json'), 'null');
  refuses(() => runWorker({ packDir: dir, events: [] }), 'bad_pack');

  const good = tree(t, { entry: 'index.mjs' });
  refuses(() => runWorker({ packDir: good, events: [], timeoutMs: 'soon' }), 'bad_usage');
  refuses(() => runWorker({ packDir: good, events: [], maxBuffer: 0 }), 'bad_usage');
  refuses(() => runWorker({ packDir: good, events: [], guard: 'nope' }), 'bad_usage');
  refuses(() => runWorker({ packDir: good, events: [], traveler: { id: 5 } }), 'unknown_traveler');
});

test('a worker traveler carries permissions as a list of names', (t) => {
  const dir = tree(t, { entry: 'index.mjs' });
  for (const permissions of ['decide', ['decide', ''], [7]]) {
    refuses(
      () => runWorker({ packDir: dir, events: [], traveler: { id: 'p', permissions } }),
      'unknown_traveler',
    );
  }
});

test('a worker timeout of zero is refused, because zero disables the timeout', () => {
  assert.throws(
    () => runWorker({ packDir: '/nonexistent-pack', events: [], timeoutMs: 0 }),
    (error) => error.code === 'bad_usage',
  );
});

test('a manifest that is a symlink is refused, because the manifest is authority', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'pipestruct-manifest-link-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'pipe-tmp');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.mjs'), PIPE);
  const outside = join(root, 'manifest.json');
  writeFileSync(outside, JSON.stringify({
    schemaVersion: 1, name: 'pipe-tmp', description: 'a pack manifest reached through a link', version: '1.0.0', entry: 'index.mjs',
  }));
  try {
    symlinkSync(outside, join(dir, 'pack.json'));
  } catch {
    t.skip('symlinks are not available');
    return;
  }
  await refusesAsync(loadPack(dir), 'bad_manifest');
});

test('a package.json that is a link does not decide the entry module type', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'pipestruct-package-link-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const entry = join(root, 'index.js');
  writeFileSync(entry, 'export default {};\n');
  const outside = join(root, 'outside-package.json');
  writeFileSync(outside, JSON.stringify({ type: 'module' }));
  try {
    symlinkSync(outside, join(root, 'package.json'));
  } catch {
    t.skip('symlinks are not available');
    return;
  }
  assert.ok(moduleEntryProblem(entry), 'the linked manifest is not a readable package.json for this pack');
});
