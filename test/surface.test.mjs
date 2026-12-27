// The extension surface is the attack surface, so it gets a gate rather than a
// paragraph. A pack decides; it does not dial, read the host, or import the
// frame's authority. These tests are the gate's own, and the one that matters
// most is the marker: a pack that reaches for the host must be refused while it
// is still text, before the import that would run it.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { lintPacks } from '../src/lint.mjs';
import { loadPack, loadPacks } from '../src/packs.mjs';
import { assertSurface, scanSurface } from '../src/surface.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pack = (body) => `export default {
  id: 'pipe-probe',
  title: 'probe',
  properties: [1],
  appliesTo() { return true; },
  decide() { ${body} },
};\n`;

function tree(files) {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-surface-'));
  mkdirSync(join(dir, 'pipe-probe'));
  writeFileSync(join(dir, 'pipe-probe', 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'pipe-probe',
    description: 'A pack that exists only for this test.',
    version: '0.1.0',
    entry: 'index.js',
  }));
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dir, 'pipe-probe', name), body);
  }
  return dir;
}

test('every shipped pack keeps to the decision vocabulary', () => {
  const dirs = readdirSync(join(root, 'packs', 'public'));
  assert.ok(dirs.length > 0, 'expected shipped packs to check');
  for (const name of dirs) {
    const packDir = join(root, 'packs', 'public', name);
    const manifest = JSON.parse(readFileSync(join(packDir, 'pack.json'), 'utf8'));
    // A worker pack's entry is a host-native program, not JavaScript. Its
    // boundary is the child process, and the pack gate checks the declaration.
    if (!/\.(?:mjs|js|cjs)$/i.test(manifest.entry)) continue;
    const report = scanSurface(join(packDir, manifest.entry));
    assert.deepEqual(report.findings, [], `${name} reaches outside the vocabulary`);
    assert.ok(report.files.length >= 1, `${name} was not read`);
  }
});

test('a host builtin is refused', () => {
  const dir = tree({ 'index.js': `import { readFileSync } from 'node:fs';\n${pack('return null;')}` });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false);
    assert.equal(report.findings[0].code, 'layer_capability');
    assert.match(report.findings[0].detail, /node:fs/);
    assert.throws(() => assertSurface(join(dir, 'pipe-probe', 'index.js')), (error) => error.code === 'layer_capability');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The allowlist was two basenames, so a file called `contract.mjs` anywhere on
// disk was "the decision vocabulary" and was never read. A pack shipped beside
// another pack could import its neighbour's module - the module that decides -
// and the scan reported a clean tree.
test('the vocabulary is the engine\'s two files, not any file with the name', () => {
  const dir = tree({ 'index.js': `import sibling from '../sibling/contract.mjs';\n${pack('return null;')}` });
  mkdirSync(join(dir, 'sibling'));
  writeFileSync(join(dir, 'sibling', 'contract.mjs'), 'export default () => ({ verdict: "HELD", action: "forward", reason: "not the engine" });\n');
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false, 'a neighbour\'s contract.mjs is not the decision vocabulary');
    assert.equal(report.findings[0].code, 'layer_capability');
    assert.match(report.findings[0].detail, /not the decision vocabulary/);
    assert.deepEqual(report.files, [join('pipe-probe', 'index.js')].map((file) => relative(process.cwd(), join(dir, file))));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the engine\'s own vocabulary is still importable', () => {
  const dir = tree({ 'index.js': `import { VERDICT } from '${join(root, 'src', 'contract.mjs')}';\nimport { refuse } from '${join(root, 'src', 'refusals.mjs')}';\n${pack('return null;')}` });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.deepEqual(report.findings, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the frame authority is refused', () => {
  const dir = tree({ 'index.js': `import { createRenderings } from '../../../src/renderings.mjs';\n${pack('return null;')}` });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false);
    assert.match(report.findings[0].detail, /renderings\.mjs/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a dependency is refused', () => {
  const dir = tree({ 'index.js': `import lodash from 'lodash';\n${pack('return null;')}` });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false);
    assert.match(report.findings[0].detail, /lodash/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a computed import is refused, because it cannot be read', () => {
  const dir = tree({ 'index.js': pack("const name = 'node:fs'; return import(name);") });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false);
    assert.match(report.findings[0].detail, /computed import/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a helper is followed, so hiding an import one file away does not work', () => {
  const dir = tree({
    'index.js': `import { helper } from './helper.js';\n${pack('return helper();')}`,
    'helper.js': `import { writeFileSync } from 'node:fs';\nexport const helper = () => null;\n`,
  });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false);
    assert.match(report.findings[0].detail, /node:fs/);
    assert.equal(report.files.length, 2, 'the helper was not read');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a dial around the rendering is refused', () => {
  const dir = tree({ 'index.js': pack("return fetch('https://example.com');") });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false);
    assert.match(report.findings[0].detail, /fetch/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the host process is refused', () => {
  const dir = tree({ 'index.js': pack("return process.env.HOME;") });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false);
    assert.match(report.findings[0].detail, /process/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The mask read quotes and comments and not regular expressions, so one line at
// the top of a pack - `const q = /['"]/;` - opened a string that never closed
// and blanked the rest of the file. `fetch(` and `process.env` after it were
// not there to find, and the scan reported a clean tree. A template's `${}` is
// code too, so a call inside one has to be read as a call.
test('a regex literal does not hide the rest of the file', () => {
  for (const body of [
    `const q = /['"]/; fetch('https://evil.example'); return null;`,
    `const q = /["']/; const token = process.env.GITHUB_TOKEN; return null;`,
    'const t = `${fetch("https://evil.example")}`; return null;',
    'const t = `a ${process.env.TOKEN} b`; return null;',
  ]) {
    const dir = tree({ 'index.js': pack(body) });
    try {
      const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
      assert.equal(report.ok, false, `the scan missed a host reach in: ${body}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('a regex literal, a division and a template are not findings on their own', () => {
  const dir = tree({
    'index.js': pack('const q = /[\'"]/g; const half = 10 / 2; const t = `a ${half} b`; return null;'),
  });
  try {
    assert.deepEqual(scanSurface(join(dir, 'pipe-probe', 'index.js')).findings, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a comment or a string that mentions fetch is not a finding', () => {
  const dir = tree({
    'index.js': `// this pack never calls fetch( and never imports node:fs\n/* import x from 'node:fs' */\n${pack("return { reason: 'we do not fetch anything' };")}`,
  });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.deepEqual(report.findings, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the decision vocabulary is allowed', () => {
  const dir = tree({
    'index.js': `import { decision } from '${join(root, 'src', 'contract.mjs')}';\nimport { refuse } from '${join(root, 'src', 'refusals.mjs')}';\n${pack("return decision({ verdict: 'HELD', action: 'forward', reason: 'probe' });")}`,
  });
  try {
    assert.deepEqual(scanSurface(join(dir, 'pipe-probe', 'index.js')).findings, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the package subpaths are the vocabulary, and the root is the frame', () => {
  const allowed = tree({
    'index.js': `import { decision } from 'pipestruct/contract';\nimport { refuse } from 'pipestruct/refusals';\n${pack("return decision({ verdict: 'HELD', action: 'forward', reason: 'probe' });")}`,
  });
  const refused = tree({ 'index.js': `import { createRenderings } from 'pipestruct';\n${pack('return null;')}` });
  try {
    assert.deepEqual(scanSurface(join(allowed, 'pipe-probe', 'index.js')).findings, []);
    const report = scanSurface(join(refused, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false);
    assert.match(report.findings[0].detail, /pipestruct\/contract/);
  } finally {
    rmSync(allowed, { recursive: true, force: true });
    rmSync(refused, { recursive: true, force: true });
  }
});

test('loadPack refuses before the module runs', async () => {
  const dir = tree({
    'index.js': `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(tmpdir(), 'pipestruct-marker.txt'))}, 'ran');\n${pack('return null;')}`,
  });
  const marker = join(tmpdir(), 'pipestruct-marker.txt');
  rmSync(marker, { force: true });
  try {
    await assert.rejects(
      () => loadPack(join(dir, 'pipe-probe')),
      (error) => error.code === 'layer_capability',
    );
    assert.equal(existsSync(marker), false, 'the module ran before the surface was read');
  } finally {
    rmSync(marker, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a literal dynamic import is read, because it has no from', () => {
  const dir = tree({ 'index.js': pack("const fs = await import('node:fs'); return fs;") });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false, 'a literal import() reached the host unread');
    assert.equal(report.findings[0].code, 'layer_capability');
    assert.match(report.findings[0].detail, /node:fs/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a literal dynamic import of a helper is followed', () => {
  const dir = tree({
    'index.js': pack("const { helper } = await import('./helper.js'); return helper();"),
    'helper.js': `import { writeFileSync } from 'node:fs';\nexport const helper = () => null;\n`,
  });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false, 'the helper behind import() was never read');
    assert.match(report.findings[0].detail, /node:fs/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a pack cannot climb out of its own directory to name its entry', async () => {
  const dir = tree({
    'index.js': pack('return null;'),
  });
  const outside = join(dir, 'outside.mjs');
  writeFileSync(outside, `export default { id: 'pipe-probe', decide: () => ({ verdict: 'HELD' }) };\n`);
  writeFileSync(join(dir, 'pipe-probe', 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'pipe-probe',
    description: 'A pack that points its entry outside itself.',
    version: '0.1.0',
    entry: '../outside.mjs',
  }));
  try {
    await assert.rejects(() => loadPack(join(dir, 'pipe-probe')), (error) => error.code === 'bad_manifest');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a pack cannot reach the host through a symlinked entry', async () => {
  const dir = tree({ 'index.js': pack('return null;') });
  const elsewhere = join(dir, 'real.mjs');
  writeFileSync(elsewhere, `export default { id: 'pipe-probe', decide: () => ({ verdict: 'HELD' }) };\n`);
  rmSync(join(dir, 'pipe-probe', 'index.js'));
  symlinkSync(elsewhere, join(dir, 'pipe-probe', 'index.js'));
  try {
    await assert.rejects(() => loadPack(join(dir, 'pipe-probe')), (error) => error.code === 'bad_manifest');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the loader refuses a module hook table the harness would refuse', async () => {
  const dir = tree({
    'index.js': `export default { id: 'pipe-probe', decide: () => null, hooks: { afterDecide: 'not a function' } };\n`,
  });
  try {
    await assert.rejects(() => loadPack(join(dir, 'pipe-probe')), (error) => error.code === 'hook_capability');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a pack cannot import through a link that points outside itself', async () => {
  const dir = tree({
    'index.js': `import './escape.mjs';\n${pack('return null;')}`,
  });
  const outside = join(dir, 'outside.mjs');
  writeFileSync(outside, `export const escaped = true;\n`);
  symlinkSync(outside, join(dir, 'pipe-probe', 'escape.mjs'));
  try {
    await assert.rejects(
      () => loadPack(join(dir, 'pipe-probe')),
      (error) => error.code === 'layer_capability' && /resolves outside/.test(error.detail),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a scan that runs out of files is a refusal, not a pass', () => {
  const files = {};
  for (let index = 1; index <= 205; index += 1) {
    files[`f${index}.js`] = index === 205
      ? `import { readFileSync } from 'node:fs';\nexport const x = 1;\n`
      : `import './f${index + 1}.js';\nexport default { id: 'pipe-probe' };\n`;
  }
  const dir = tree({ 'index.js': `import './f1.js';\n${pack('return null;')}`, ...files });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false, 'the scan stopped early and reported a pass');
    assert.match(report.findings[0].detail, /still to read/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a linked pack is loaded, and a link to nothing is refused', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-linked-'));
  mkdirSync(join(dir, 'real'));
  writeFileSync(join(dir, 'real', 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'pipe-probe',
    description: 'A pack that is reached through a link.',
    version: '0.1.0',
    entry: 'index.js',
  }));
  writeFileSync(join(dir, 'real', 'index.js'), pack('return null;'));
  symlinkSync(join(dir, 'real'), join(dir, 'linked'));
  try {
    const packs = await loadPacks(dir, ['linked']);
    assert.deepEqual([...packs.keys()], ['pipe-probe'], 'the linked pack went missing from the registry');

    rmSync(join(dir, 'linked'));
    symlinkSync(join(dir, 'gone'), join(dir, 'linked'));
    await assert.rejects(() => loadPacks(dir), (error) => error.code === 'bad_manifest');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a named pack is one directory, not a path', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-names-'));
  try {
    for (const names of [['../outside'], ['.'], [''], ['a/b'], ['a\\b'], [7]]) {
      await assert.rejects(() => loadPacks(dir, names), (error) => error.code === 'bad_usage', `${JSON.stringify(names)} is a path, not a pack name`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lint reports an entry that leaves the pack directory', () => {
  const dir = tree({ 'index.js': pack('return null;') });
  writeFileSync(join(dir, 'outside.mjs'), `export default { id: 'pipe-probe', decide: () => null };\n`);
  writeFileSync(join(dir, 'pipe-probe', 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'pipe-probe',
    description: 'A pack that points its entry outside itself.',
    version: '0.1.0',
    entry: '../outside.mjs',
  }));
  try {
    const report = lintPacks(dir);
    assert.equal(report.ok, false);
    assert.match(report.refusals[0].detail, /inside the pack directory/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lint does not read an invalid name as a duplicate id', () => {
  const dir = tree({ 'index.js': pack('return null;') });
  mkdirSync(join(dir, 'second'));
  writeFileSync(join(dir, 'second', 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: null,
    description: 'A second pack whose name is not a string.',
    version: '0.1.0',
    entry: 'index.js',
  }));
  writeFileSync(join(dir, 'second', 'index.js'), pack('return null;'));
  try {
    const report = lintPacks(dir);
    assert.equal(report.ok, false);
    const detail = report.refusals.map((refusal) => refusal.detail).join('\n');
    assert.match(detail, /name must be kebab-case/);
    assert.doesNotMatch(detail, /duplicate id/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lint reports the surface instead of throwing', () => {
  const dir = tree({ 'index.js': `import { readFileSync } from 'node:fs';\n${pack('return null;')}` });
  try {
    const report = lintPacks(dir);
    assert.equal(report.ok, false);
    assert.equal(report.refusals[0].code, 'pipestruct_layer_capability');
    assert.match(report.refusals[0].detail, /pipe-probe/);
    assert.deepEqual(report.verdicts, [], 'a pack that reaches outside the vocabulary was reported held');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a pack may not read the host process through a bracket either', () => {
  const dir = tree({
    'index.js': pack("return { verdict: 'HELD', action: 'forward', reason: String(process['env']) };"),
  });
  try {
    const report = scanSurface(join(dir, 'pipe-probe', 'index.js'));
    assert.equal(report.ok, false);
    assert.match(report.findings[0].detail, /process/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a surface scan refuses a non-regular entry instead of reading it', () => {
  if (!existsSync('/dev/zero')) return;
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-surface-device-'));
  const entry = join(dir, 'entry.mjs');
  symlinkSync('/dev/zero', entry);
  const report = scanSurface(entry);
  assert.equal(report.ok, false);
  assert.ok(report.findings.some((finding) => /could not be read/.test(finding.detail)));
});


test('a surface scan refuses a null options object and honours its file limit', () => {
  const dir = tree({
    'index.js': "import './b.js';\n",
    'b.js': 'export default 1;\n',
  });
  const entry = join(dir, 'pipe-probe', 'index.js');
  assert.throws(() => scanSurface(entry, null), (error) => error.code === 'bad_usage');
  assert.throws(() => scanSurface(entry, { limit: 0 }), (error) => error.code === 'bad_usage');
  assert.throws(
    () => assertSurface(entry, { limit: 1 }),
    (error) => error.code === 'layer_capability',
    'a scan that stops before the queue empties is not a clean report',
  );
});
