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
