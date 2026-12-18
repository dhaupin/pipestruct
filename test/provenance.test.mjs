import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ACTION, OP_CLASS, VERDICT, decision } from '../src/contract.mjs';
import { createFabric } from '../src/fabric.mjs';
import { runPipe } from '../src/harness.mjs';
import { LAYER } from '../src/layers.mjs';
import { createBudget } from '../src/levers.mjs';
import { lintPacks } from '../src/lint.mjs';
import { mash } from '../src/mash.mjs';
import { loadPack } from '../src/packs.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (expected) => (error) => error instanceof PipeRefusal && error.code === expected;

const event = () => ({ id: 'e1', key: 'k', class: OP_CLASS.SERIAL, seq: 0, payload: null });

// A pack someone wrote at home. No manifest, no directory under packs/, never
// shipped by this repository.
const custom = {
  id: 'pipe-my-own-firewall',
  decide: () => decision({ verdict: VERDICT.HELD, action: ACTION.DROP, reason: 'my own rule', key: 'k' }),
};

const run = (pack, { fabric = null, traveler = null } = {}) =>
  runPipe({
    pack,
    events: [event()],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(10),
    tier: 'private',
    fabric,
    traveler,
  }).receipts;

test('a pack written outside this repository runs the same as one shipped in it', () => {
  const fabric = createFabric();
  fabric.object({ kind: 'pipe', id: 'pipe-my-own-firewall' });
  fabric.group({ id: 'mine', permissions: ['observe', 'decide'], objects: ['pipe:pipe-my-own-firewall'] });
  const traveler = fabric.init({ id: 'p', layer: LAYER.PACKS, groups: ['mine'] });

  const withRegistry = run(custom, { fabric, traveler });
  const withoutRegistry = run(custom);

  assert.equal(withRegistry[0].action, ACTION.DROP);
  // The decision and the effect are identical; the receipt names who spent.
  const { attribution: named, ...decided } = withRegistry[0];
  const { attribution: unnamed, ...same } = withoutRegistry[0];
  assert.deepEqual(decided, same, 'the registry changed the outcome, not the pack');
  assert.equal(named.consumer, 'p');
  assert.equal(unnamed.consumer, custom.id);
});

test('the registry refuses a custom pack and a shipped pack with the same code', () => {
  const fabric = createFabric();
  fabric.object({ kind: 'pipe', id: 'pipe-my-own-firewall' });
  fabric.object({ kind: 'pipe', id: 'pipe-secret-scan' });
  fabric.group({ id: 'nothing', permissions: ['observe'], objects: ['pipe:pipe-my-own-firewall', 'pipe:pipe-secret-scan'] });
  const traveler = fabric.init({ id: 'p', layer: LAYER.PACKS, groups: ['nothing'] });

  assert.throws(() => run(custom, { fabric, traveler }), code('not_granted'));

  const shipped = { id: 'pipe-secret-scan', decide: custom.decide };
  assert.throws(() => run(shipped, { fabric, traveler }), code('not_granted'));
});

test('where a manifest lives confers nothing: the same tree, the same verdict', () => {
  const shipped = lintPacks(join(root, 'packs'));
  assert.equal(shipped.ok, true);

  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-prov-'));
  const packDir = join(dir, 'pipe-homegrown');
  mkdirSync(packDir);
  writeFileSync(join(packDir, 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name: 'pipe-homegrown',
    description: 'A pack written somewhere else entirely, to prove location confers nothing.',
    version: '0.1.0',
    entry: 'index.js',
  }));
  writeFileSync(join(packDir, 'index.js'), 'export default { id: "pipe-homegrown", decide: () => ({ verdict: "HELD", action: "forward" }) };\n');

  const homegrown = lintPacks(dir);
  assert.equal(homegrown.ok, true);
  assert.deepEqual(homegrown.verdicts, [{ pack: 'pipe-homegrown', verdict: 'HELD' }]);

  // And it loads from there, with no path assumption about the repository.
  const loaded = loadPack(packDir);
  assert.ok(loaded instanceof Promise);
});

test('a custom pack and a shipped pack mash as equals, and being shipped grants nothing', async () => {
  const shipped = await loadPack(join(root, 'packs', 'public', 'pipe-secret-scan'));
  const both = mash([custom, shipped]);

  const fabric = createFabric();
  for (const id of [custom.id, shipped.id]) fabric.object({ kind: 'pipe', id });
  fabric.group({
    id: 'both',
    permissions: ['observe', 'decide'],
    objects: [`pipe:${custom.id}`, `pipe:${shipped.id}`],
  });
  const traveler = fabric.init({ id: 'p', layer: LAYER.PACKS, groups: ['both'] });

  // The strictest member wins, whichever one it is and wherever it came from.
  assert.equal(run(both, { fabric, traveler })[0].action, ACTION.DROP);

  // Being shipped by this repository is not a grant. Grant only the custom
  // pack and the mash is refused for the shipped member.
  const narrow = createFabric();
  for (const id of [custom.id, shipped.id]) narrow.object({ kind: 'pipe', id });
  narrow.group({ id: 'only-mine', permissions: ['observe', 'decide'], objects: [`pipe:${custom.id}`] });
  const mineOnly = narrow.init({ id: 'p', layer: LAYER.PACKS, groups: ['only-mine'] });

  assert.throws(
    () => run(both, { fabric: narrow, traveler: mineOnly }),
    (error) => code('not_granted')(error) && error.message.includes(shipped.id),
  );
});
