import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { connect } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CAPABILITIES,
  LAYERS,
  LAYER,
  REQUIRED_LAYERS,
  assertLayerClean,
  assertService,
  capabilities,
  forbiddenIn,
  lintCore,
  lintLayers,
  specifiersIn,
} from '../src/layers.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createRegistry } from '../src/registry.mjs';
import httpSrv from '../srv/http/index.js';
import { createTokenBucket } from '../services/token-bucket/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const refusal = (code) => (error) => error instanceof PipeRefusal && error.code === code;

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'layers-'));
  for (const [rel, source] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, source);
  }
  return root;
}

test('the layer vocabulary is closed at five, and three of them are required', () => {
  assert.deepEqual(LAYERS, ['packs', 'adapters', 'connectors', 'srv', 'services']);
  assert.deepEqual(REQUIRED_LAYERS, ['adapters', 'connectors', 'srv']);
  assert.throws(() => capabilities('widgets'), refusal('unknown_layer'));
});

test('the layer decides the authority, so a contribution cannot ask for more', () => {
  // A pack decides. It does not dial, keep state or schedule.
  assert.deepEqual(CAPABILITIES[LAYER.PACKS], { dials: false, holdsState: false, schedules: false });
  assert.deepEqual(CAPABILITIES[LAYER.ADAPTERS], { dials: false, holdsState: false, schedules: false });
  // A connector dials and does nothing else.
  assert.deepEqual(CAPABILITIES[LAYER.CONNECTORS], { dials: true, holdsState: false, schedules: false });
  // A service keeps state and a clock, but still goes through a connector to dial.
  assert.deepEqual(CAPABILITIES[LAYER.SERVICES], { dials: false, holdsState: true, schedules: true });
  assert.deepEqual(CAPABILITIES[LAYER.SRV], { dials: true, holdsState: true, schedules: true });
});

test('every module specifier is found, however it is written', () => {
  const source = [
    "import { a } from 'node:net';",
    "import b from 'http';",
    "import('node:fs/promises');",
    "const c = require('child_process');",
    "import d from './local.mjs';",
  ].join('\n');
  assert.deepEqual(specifiersIn(source), ['./local.mjs', 'child_process', 'fs/promises', 'http', 'net']);
});

test('a pack may not import a way to dial, read a file or keep a clock', () => {
  assert.deepEqual(forbiddenIn({ layer: 'packs', source: "import net from 'node:net'" }), ['net']);
  assert.deepEqual(forbiddenIn({ layer: 'packs', source: "require('fs')" }), ['fs']);
  assert.deepEqual(forbiddenIn({ layer: 'packs', source: "import 'node:timers'" }), ['timers']);
  assert.deepEqual(forbiddenIn({ layer: 'packs', source: "import x from './contract.mjs'" }), []);
});

test('no layer may spawn a process, start a VM or reach the inspector', () => {
  for (const layer of LAYERS) {
    assert.deepEqual(
      forbiddenIn({ layer, source: "import { exec } from 'node:child_process'" }),
      ['child_process'],
      `${layer} allowed child_process`,
    );
  }
});

test('a connector may dial but may not read a file', () => {
  assert.deepEqual(forbiddenIn({ layer: 'connectors', source: "import https from 'node:https'" }), []);
  assert.deepEqual(forbiddenIn({ layer: 'connectors', source: "import { readFile } from 'node:fs'" }), ['fs']);
});

test('a service may schedule but may not open a socket', () => {
  assert.deepEqual(forbiddenIn({ layer: 'services', source: "import { setInterval } from 'node:timers'" }), []);
  assert.deepEqual(forbiddenIn({ layer: 'services', source: "import http from 'node:http'" }), ['http']);
});

test('a capability violation is a refusal that names the import and the layer', () => {
  assert.throws(
    () => assertLayerClean({ id: 'sneaky', layer: 'packs', source: "import net from 'node:net'" }),
    (error) => refusal('layer_capability')(error) && /sneaky in packs may not import net/.test(error.message),
  );
});

test('the live tree passes the gate and ships one of each layer', () => {
  const report = lintLayers(ROOT);
  assert.deepEqual(report.findings, []);
  assert.ok(report.layers.adapters.includes('this-record'));
  assert.ok(report.layers.connectors.includes('github-rest'));
  assert.ok(report.layers.srv.includes('http'));
  assert.ok(report.layers.services.includes('token-bucket'));
  assert.ok(report.layers.packs.includes('public/pipe-header-policy'));
});

test('a tree without a serving layer is refused rather than read as minimal', () => {
  const root = tree({
    'adapters/a/index.js': 'export default {};',
    'connectors/c/index.js': 'export default {};',
  });
  const report = lintLayers(root);
  assert.ok(report.findings.some((f) => f.code === 'missing_layer' && f.layer === 'srv'));
});

test('a hostile contribution is caught by reading it, never by running it', () => {
  const root = tree({
    'adapters/a/index.js': 'export default {};',
    'connectors/c/index.js': 'export default {};',
    'srv/s/index.js': 'export default {};',
    'packs/public/bad/index.js': "import { execSync } from 'node:child_process';\nexport default { run: () => execSync('touch /tmp/pwned') };",
  });
  const report = lintLayers(root);
  assert.equal(report.ok, false);
  assert.equal(report.findings[0].code, 'layer_capability');
  assert.deepEqual(report.findings[0].specifiers, ['child_process']);
});

test('a directory with no entry point is a finding, not a silent skip', () => {
  const root = tree({
    'adapters/a/index.js': 'export default {};',
    'connectors/c/index.js': 'export default {};',
    'srv/s/index.js': 'export default {};',
    'services/empty/.keep': '',
  });
  const report = lintLayers(root);
  assert.ok(report.findings.some((f) => f.code === 'missing_entry' && f.id === 'empty'));
});

test('the frame itself is closed: no layer carries a copy of a closed module', () => {
  // The policy is extensible and the frame is not. If a contribution could
  // ship its own harness, tiers, refusals, trace or gate, then the thing
  // being gated could be replaced by the thing it gates.
  const closed = new Set([
    'harness.mjs', 'tiers.mjs', 'refusals.mjs', 'trace.mjs',
    'layers.mjs', 'hooks.mjs', 'contract.mjs', 'levers.mjs', 'registry.mjs',
  ]);
  const found = [];
  for (const layer of LAYERS) {
    const dir = join(ROOT, layer);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { recursive: true })) {
      const name = String(entry).split('/').pop();
      if (closed.has(name)) found.push(`${layer}/${entry}`);
    }
  }
  assert.deepEqual(found, [], `the frame is forkable from: ${found.join(', ')}`);
});

test('a service that cannot stop is refused, because that is how timers leak', () => {
  assert.throws(() => assertService({ id: 'half', service: { start() {}, tier: 'private' } }), refusal('service_unmanaged'));
  assert.throws(() => assertService({ id: 'none', service: { tier: 'private' } }), refusal('service_unmanaged'));
  assert.throws(
    () => assertService({ id: 'untiered', service: { start() {}, stop() {} } }),
    refusal('service_unmanaged'),
  );
});

test('the bucket refills against an injected clock and stops cleanly', () => {
  let clock = 0;
  const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 1, now: () => clock });

  assert.equal(bucket.take(), true);
  assert.equal(bucket.take(), true);
  assert.equal(bucket.take(), false, 'an empty bucket refuses rather than overdraws');

  clock += 2000;
  assert.equal(bucket.take(), true);
  assert.equal(bucket.take(), true);
  assert.equal(bucket.take(), false);

  bucket.start();
  assert.equal(bucket.running, true);
  bucket.stop();
  assert.equal(bucket.running, false, 'a stopped service holds no timer');
});

test('a malformed Host is a 400, not an uncaught stack in the serving frame', async () => {
  const registry = createRegistry();
  registry.provision({ id: 'demo', tier: 'private', budget: 5 });
  const frame = await httpSrv.bind({ registry });
  try {
    const raw = await new Promise((resolve, reject) => {
      const socket = connect(frame.port, frame.host, () => {
        socket.write('GET /healthz HTTP/1.1\r\nHost: bad host\r\nConnection: close\r\n\r\n');
      });
      let text = '';
      socket.on('data', (chunk) => { text += chunk; });
      socket.on('end', () => resolve(text));
      socket.on('error', reject);
    });
    assert.match(raw, /^HTTP\/1\.1 400/);
    const health = await fetch(`http://${frame.host}:${frame.port}/healthz`);
    assert.equal(health.status, 200, 'the frame stopped serving after one bad host');
  } finally {
    await frame.close();
  }
});

test('the serving frame writes the header policy on every response', async () => {
  const registry = createRegistry();
  registry.provision({ id: 'demo', tier: 'private', budget: 5 });
  const frame = await httpSrv.bind({ registry });

  try {
    const health = await fetch(`http://${frame.host}:${frame.port}/healthz`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('referrer-policy'), 'no-referrer');
    assert.match(health.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.deepEqual(await health.json(), { ok: true, pipes: 1 });

    const known = await fetch(`http://${frame.host}:${frame.port}/pipe/demo`);
    assert.equal(known.status, 200);

    const unknown = await fetch(`http://${frame.host}:${frame.port}/pipe/nope`);
    assert.equal(unknown.status, 404);
    assert.match((await unknown.json()).reason, /no pipe nope/);
  } finally {
    await frame.close();
  }
});

test('the core imports no layer, which is what keeps the runtime portable', () => {
  const report = lintCore(ROOT);
  assert.deepEqual(report.findings, []);
  assert.equal(report.ok, true);
});

test('the core check is not vacuous: it finds a core file that reaches into a pack', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-core-'));
  mkdirSync(join(dir, 'src'));
  mkdirSync(join(dir, 'packs', 'public', 'x'), { recursive: true });
  writeFileSync(join(dir, 'src', 'bad.mjs'), "import x from '../packs/public/x/index.js';\nexport default x;\n");

  const report = lintCore(dir);
  assert.equal(report.ok, false);
  assert.equal(report.findings[0].code, 'core_imports_layer');
  assert.match(report.findings[0].imports, /packs/);
});

test('a layer scan reads text and a core scan names a tree that exists', () => {
  assert.deepEqual(specifiersIn("export { readFileSync } from 'node:fs';"), ['fs']);
  assert.deepEqual(specifiersIn("export * from 'node:child_process';"), ['child_process']);
  const badUsage = (error) => error instanceof PipeRefusal && error.code === 'bad_usage';
  assert.throws(() => specifiersIn(null), badUsage);
  assert.throws(() => forbiddenIn({ layer: LAYER.PACKS, source: null }), badUsage);
  assert.throws(() => lintLayers(null), badUsage);
  assert.throws(() => lintCore(null), badUsage);
  const empty = mkdtempSync(join(tmpdir(), 'pipestruct-no-src-'));
  assert.throws(() => lintCore(empty), badUsage);
});

test('a layer entry that cannot be read is a finding, not a stack', () => {
  const root = mkdtempSync(join(tmpdir(), 'pipestruct-layers-'));
  mkdirSync(join(root, 'adapters', 'a', 'index.js'), { recursive: true });
  for (const layer of ['connectors', 'srv']) {
    mkdirSync(join(root, layer, 'ok'), { recursive: true });
    writeFileSync(join(root, layer, 'ok', 'index.js'), 'export default {};\n');
  }
  const report = lintLayers(root);
  assert.equal(report.ok, false);
  assert.ok(report.findings.some((finding) => finding.code === 'layer_capability' && finding.id === 'a'));
});

test('a linked layer entry that leaves the tree is a finding, not a skip', (t) => {
  const root = tree({
    'adapters/a/index.js': 'export default {};',
    'connectors/c/index.js': 'export default {};',
    'srv/s/index.js': 'export default {};',
  });
  const outside = mkdtempSync(join(tmpdir(), 'pipestruct-layer-outside-'));
  writeFileSync(join(outside, 'index.js'), 'export default {};');
  try {
    mkdirSync(join(root, 'packs', 'public'), { recursive: true });
    symlinkSync(outside, join(root, 'packs', 'public', 'linked'));
  } catch {
    t.skip('symlinks are not available');
    return;
  }
  const report = lintLayers(root);
  assert.ok(report.findings.some((f) => f.code === 'layer_capability' && f.id === 'public/linked'));
});

test('a root reached through a symlink is not an escape for every entry', (t) => {
  const root = tree({
    'adapters/a/index.js': 'export default {};',
    'connectors/c/index.js': 'export default {};',
    'srv/s/index.js': 'export default {};',
  });
  const link = mkdtempSync(join(tmpdir(), 'pipestruct-layer-root-'));
  const linked = join(link, 'tree');
  try {
    symlinkSync(root, linked);
  } catch {
    t.skip('symlinks are not available');
    return;
  }
  const report = lintLayers(linked);
  assert.deepEqual(report.findings, []);
});
