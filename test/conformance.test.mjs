import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { mash } from '../src/mash.mjs';
import { loadPack } from '../src/packs.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { packFromTable } from '../src/table.mjs';

// Every case under spec/conformance is run against this engine, so the spec is
// a fact about the implementation rather than an aspiration about a future one.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const caseDir = join(root, 'spec', 'conformance', 'cases');
const fixtureDir = join(root, 'spec', 'conformance', 'fixtures');
const packDir = join(root, 'packs', 'public');

const cases = readdirSync(caseDir)
  .filter((name) => name.endsWith('.json'))
  .sort()
  .map((name) => ({ name, ...JSON.parse(readFileSync(join(caseDir, name), 'utf8')) }));

const resolvePack = async (spec) => {
  // An object is a table pack: the logic is data, so a port in another
  // language can run this same case without porting this engine's packs.
  if (spec && typeof spec === 'object') return packFromTable(spec);
  if (spec.startsWith('mash:')) {
    const members = await Promise.all(spec.slice(5).split('+').map((name) => loadPack(join(packDir, name))));
    return mash(members);
  }
  if (spec.startsWith('fixture:')) return loadPack(join(fixtureDir, spec.slice(8)));
  return loadPack(join(packDir, spec));
};

test('there are conformance cases, and each one names what it proves', () => {
  assert.ok(cases.length >= 6, `expected at least six cases, found ${cases.length}`);
  for (const item of cases) {
    assert.equal(typeof item.id, 'string', `${item.name} has no id`);
    assert.equal(typeof item.spec, 'string', `${item.id} does not name the clause it proves`);
    assert.ok(item.given && item.given.pack && typeof item.given.pack !== 'undefined', `${item.id} has no pack`);
    assert.ok(Array.isArray(item.events) && item.events.length > 0, `${item.id} has no events`);
    assert.ok(item.expect && (item.expect.receipts || item.expect.refuses), `${item.id} expects nothing`);
  }
});

for (const item of cases) {
  test(`conformance: ${item.id}`, async () => {
    const renderings = createRenderings();
    // The pack is resolved inside the run, so a table that is refused at load
    // is a case outcome. Resolving it outside made a load-time refusal an
    // uncaught throw, which meant the suite could not state that rule at all.
    const run = async () => {
      const pack = await resolvePack(item.given.pack);
      const rendering = resolveRendering(renderings, item.given.rendering ?? 'virtual', {
        tier: item.given.tier,
        armedKey: item.given.rendering && item.given.rendering !== 'virtual' ? 'conformance' : null,
      });
      return runPipe({
        pack,
        events: item.events,
        rendering,
        budget: createBudget(item.given.budget),
        tier: item.given.tier,
      });
    };

    if (item.expect.refuses) {
      await assert.rejects(run, (error) => error instanceof PipeRefusal && error.code === item.expect.refuses,
        `${item.id} should refuse with ${item.expect.refuses}`);
      return;
    }

    const { receipts } = await run();
    assert.equal(receipts.length, item.expect.receipts.length, `${item.id} receipt count`);
    item.expect.receipts.forEach((expected, index) => {
      for (const [field, value] of Object.entries(expected)) {
        assert.deepEqual(receipts[index][field], value, `${item.id} receipt ${index}.${field}`);
      }
    });
    if (item.expect.reasonIncludes) {
      assert.ok(
        receipts.some((receipt) => String(receipt.reason).includes(item.expect.reasonIncludes)),
        `${item.id} should name ${item.expect.reasonIncludes}`,
      );
    }
  });
}
