import test from 'node:test';
import assert from 'node:assert/strict';

import { createRegistry } from '../src/registry.mjs';
import { createBudget } from '../src/levers.mjs';
import { PipeRefusal } from '../src/refusals.mjs';

test('a provisioned instance carries its own tier and budget', () => {
  const registry = createRegistry();
  const receipt = registry.provision({ id: 'vant', tier: 'staging', budget: 50 });
  assert.equal(receipt.ok, true);
  assert.equal(receipt.tier, 'staging');
  assert.equal(receipt.budget, 50);
  assert.deepEqual(registry.list(), [{ id: 'vant', tier: 'staging', budget: 50, spent: 0 }]);
});

test('two instances share no reference', () => {
  const registry = createRegistry();
  registry.provision({ id: 'a', budget: 10 });
  registry.provision({ id: 'b', budget: 10 });
  assert.equal(registry.assertIsolated('a', 'b'), true);

  registry.get('a').budget.spend();
  assert.equal(registry.get('a').budget.spent, 1);
  assert.equal(registry.get('b').budget.spent, 0);
});

test('revoking destroys the key, the state and the instance', () => {
  const registry = createRegistry();
  registry.provision({ id: 'crashtest' });
  registry.arm('crashtest', 'ghp_secret');
  registry.get('crashtest').state.set('k', 'v');

  const receipt = registry.revoke('crashtest');
  assert.equal(receipt.verb, 'revoke');
  assert.equal(registry.has('crashtest'), false);
  assert.throws(
    () => registry.get('crashtest'),
    (error) => error instanceof PipeRefusal && error.code === 'revoked',
  );
});

test('an unknown id is refused even when it cannot be stringified', () => {
  const registry = createRegistry();
  assert.throws(
    () => registry.get(Object.create(null)),
    (error) => error instanceof PipeRefusal && error.code === 'revoked',
  );
});

test('a revoked instance cannot be reached for isolation checks either', () => {
  const registry = createRegistry();
  registry.provision({ id: 'd' });
  registry.revoke('d');
  assert.throws(() => registry.assertIsolated('d', 'd'), PipeRefusal);
});

test('a duplicate id is a refusal, not a silent overwrite', () => {
  const registry = createRegistry();
  registry.provision({ id: 'e' });
  assert.throws(
    () => registry.provision({ id: 'e' }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_usage',
  );
});

test('an unknown tier cannot be provisioned', () => {
  const registry = createRegistry();
  assert.throws(
    () => registry.provision({ id: 'f', tier: 'shared' }),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_tier',
  );
});

test('a provisioned instance is frozen, while arm and revoke still move its key', () => {
  const registry = createRegistry();
  registry.provision({ id: 'sealed', tier: 'private', budget: 5 });
  const instance = registry.get('sealed');
  assert.throws(() => { instance.tier = 'public'; }, TypeError);
  assert.throws(() => { instance.budget = createBudget(100); }, TypeError);
  registry.arm('sealed', 'ghp_key');
  assert.equal(instance.armedKey, 'ghp_key');
  registry.revoke('sealed');
  assert.equal(registry.has('sealed'), false);
});
