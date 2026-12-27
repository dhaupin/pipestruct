import test from 'node:test';
import assert from 'node:assert/strict';

import { PipeRefusal } from '../src/refusals.mjs';
import { VERSION, verbTable } from '../src/verbs.mjs';

const code = (expected) => (error) => error instanceof PipeRefusal && error.code === expected;

test('every verb refuses an argument that is not an options object', async () => {
  for (const [name, verb] of Object.entries(verbTable)) {
    for (const bad of [null, [], 7, 'run']) {
      await assert.rejects(
        Promise.resolve().then(() => verb(bad)),
        code('bad_usage'),
        `${name} accepted ${String(bad)} instead of refusing it`,
      );
    }
  }
});

test('a verb that needs no options still answers with none', () => {
  assert.equal(verbTable.version().version, VERSION);
  assert.equal(verbTable.tiers().ok, true);
  assert.equal(verbTable.refusals().ok, true);
});

test('a dangling worker.json is bad_manifest, not an in-process pack', async (t) => {
  const { mkdtempSync, rmSync, symlinkSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-dangling-worker-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'pack.json'), JSON.stringify({ name: 'p', title: 'p', entry: 'index.mjs' }));
  writeFileSync(join(dir, 'index.mjs'), "export default { id: 'p', title: 'p', properties: [], decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; } };\n");
  const events = join(dir, 'events.json');
  writeFileSync(events, '[]');
  try {
    symlinkSync(join(dir, 'gone.json'), join(dir, 'worker.json'));
  } catch {
    t.skip('symlinks are not available');
    return;
  }
  await assert.rejects(
    verbTable.run({ packDir: dir, eventsPath: events }),
    code('bad_manifest'),
  );
});
