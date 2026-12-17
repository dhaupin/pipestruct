import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { OP_CLASS } from '../src/contract.mjs';
import { createBudget } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { runPipe } from '../src/harness.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { classify, planFromThis, stateToTier } from '../examples/dotthis-consumer/index.mjs';
import squashPack from '../packs/public/pipe-tree-squash/index.js';

function tree(records) {
  const root = mkdtempSync(join(tmpdir(), 'this-'));
  writeFileSync(join(root, 'this.json'), JSON.stringify({ spec: '3.0.0' }));
  for (const [state, namespace, kind, subject, extra] of records) {
    const dir = join(root, state, namespace, kind);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, `${subject}.json`),
      JSON.stringify({
        id: `sha256:${subject}:${kind}`,
        kind,
        subject,
        producer: 'vant horcrux create 0.4.1',
        payload: { sha256: subject, mediaType: 'text/markdown', location: `${state}/${namespace}/boot/${subject}.md` },
        refs: [],
        ...extra,
      }),
    );
  }
  return root;
}

test('the four .this states are the four pipestruct tiers', () => {
  assert.equal(stateToTier('public'), 'public');
  assert.equal(stateToTier('staging'), 'staging');
  assert.equal(stateToTier('private'), 'private');
  assert.equal(stateToTier('local'), 'local');
  assert.throws(
    () => stateToTier('shared'),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_tier',
  );
});

test('an event kind is serial by meaning and a value kind is squashable', () => {
  assert.equal(classify('receipt'), OP_CLASS.SERIAL);
  assert.equal(classify('snapshot'), OP_CLASS.SERIAL);
  assert.equal(classify('tombstone'), OP_CLASS.SERIAL);
  assert.equal(classify('brain'), OP_CLASS.SQUASHABLE);
  assert.equal(classify('recipe'), OP_CLASS.SQUASHABLE);

  // The conservative default: an unclassified mutation is never merged.
  assert.equal(classify('something-nobody-declared'), OP_CLASS.SERIAL);
});

test('a record of an undeclared kind is refused rather than carried', () => {
  const root = tree([['private', 'keystone', 'mystery', 'thing']]);
  writeFileSync(
    join(root, 'this.json'),
    JSON.stringify({ spec: '3.0.0', kinds: { brain: { purpose: 'a brain', schema: 'kinds/brain.schema.json' } } }),
  );
  const { events, refusals } = planFromThis(root);
  assert.equal(events.length, 0);
  assert.equal(refusals[0].code, 'pipestruct_undeclared_kind');
});

test('a tree plans one event per record, keyed by subject', () => {
  const root = tree([
    ['private', 'keystone', 'brain', 'keystone'],
    ['private', 'keystone', 'receipt', 'sync-1'],
    ['staging', 'candidate', 'brain', 'keystone'],
  ]);
  const { manifest, events, refusals } = planFromThis(root);

  assert.equal(manifest.spec, '3.0.0');
  assert.equal(events.length, 3);
  assert.deepEqual(refusals, []);
  assert.deepEqual(
    events.map((event) => event.payload.state),
    ['private', 'private', 'staging'],
  );
  assert.ok(events.some((event) => event.key === 'keystone/brain/keystone'));
});

test('a blessed record that points into staging is refused', () => {
  const root = tree([
    ['public', 'keystone', 'brain', 'keystone'],
    ['private', 'keystone', 'receipt', 'sync-2', { refs: [{ rel: 'derived-from', location: 'staging/candidate/brain/keystone.json' }] }],
  ]);
  const { events, refusals } = planFromThis(root);

  assert.equal(events.length, 1);
  assert.equal(refusals.length, 1);
  assert.equal(refusals[0].code, 'pipestruct_this_ref_staging');
  assert.match(refusals[0].detail, /^private\/keystone\/receipt\//);
});

test('a staging record may point into staging', () => {
  const root = tree([
    ['staging', 'candidate', 'brain', 'keystone', { refs: [{ rel: 'derived-from', location: 'staging/candidate/brain/other.json' }] }],
  ]);
  assert.equal(planFromThis(root).refusals.length, 0);
});

test('a tree with no manifest is refused rather than read as empty', () => {
  const root = mkdtempSync(join(tmpdir(), 'this-'));
  assert.throws(
    () => planFromThis(root),
    (error) => error instanceof PipeRefusal && error.code === 'bad_this_tree',
  );
});

test('a staging candidate and its blessed twin become one forward', () => {
  // The promotion case: one subject, written once in staging and once in
  // private, is one key, so the squash lands it once.
  const root = tree([
    ['private', 'keystone', 'brain', 'keystone'],
    ['staging', 'keystone', 'brain', 'keystone'],
  ]);
  const { events } = planFromThis(root);
  assert.equal(events.length, 2);
  assert.equal(events[0].key, events[1].key);

  const result = runPipe({
    pack: squashPack,
    events,
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'staging' }),
    budget: createBudget(10),
    tier: 'staging',
  });
  assert.equal(result.receipts.filter((row) => row.outcome === 'virtual').length, 1);
  assert.equal(result.trace.budget, 10);
});
