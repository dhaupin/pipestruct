import test from 'node:test';
import assert from 'node:assert/strict';

import { PipeRefusal } from '../src/refusals.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { TIERS, assertRendering, assertTier, publishes, widen } from '../src/tiers.mjs';

test('the four tiers are the whole set', () => {
  assert.deepEqual(TIERS, ['public', 'private', 'local', 'staging']);
  assert.throws(
    () => assertTier('shared'),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_tier',
  );
});

test('a tier never widens without a grant', () => {
  assert.throws(
    () => widen('local', 'private'),
    (error) => error instanceof PipeRefusal && error.code === 'tier_widened',
  );
  assert.throws(
    () => widen('local', 'public'),
    (error) => error instanceof PipeRefusal && error.code === 'tier_widened',
  );
  assert.equal(widen('local', 'public', { granted: true }), 'public');
  assert.equal(widen('public', 'local'), 'local');
});

test('staging and public both publish, local and private do not', () => {
  assert.equal(publishes('staging'), true);
  assert.equal(publishes('public'), true);
  assert.equal(publishes('private'), false);
  assert.equal(publishes('local'), false);
});

test('staging refuses anything that dials and allows what does not', () => {
  assert.equal(assertRendering('staging', 'virtual', { dials: false }), undefined);
  for (const rendering of ['http', 'forge']) {
    assert.throws(
      () => assertRendering('staging', rendering, { dials: true }),
      (error) => error instanceof PipeRefusal && error.code === 'staging_dials',
    );
  }
});

test('the three local renderings never dial', () => {
  const renderings = createRenderings();
  for (const name of ['virtual', 'file', 'srv']) {
    assert.equal(renderings[name].dials, false);
    const resolved = resolveRendering(renderings, name, { tier: 'staging' });
    assert.ok(resolved.send({ id: 'e1', key: 'k', payload: { a: 1 } }).ok);
  }
});

test('a dialing rendering is refused while unarmed', () => {
  const renderings = createRenderings();
  for (const name of ['http', 'forge']) {
    assert.equal(renderings[name].dials, true);
    assert.throws(
      () => resolveRendering(renderings, name, { tier: 'private', armedKey: null }),
      (error) => error instanceof PipeRefusal && error.code === 'unarmed_rendering',
    );
  }
});

test('an armed rendering with no transport refuses instead of dialing', () => {
  const renderings = createRenderings();
  const armed = resolveRendering(renderings, 'forge', { tier: 'private', armedKey: 'k' });
  assert.throws(
    () => armed.send({ id: 'e1', key: 'k' }),
    (error) => error instanceof PipeRefusal && error.code === 'unimplemented_transport',
  );
});

test('an injected transport is the only way to reach the wire', () => {
  const seen = [];
  const renderings = createRenderings({
    transport: ({ rendering, event }) => {
      seen.push({ rendering, id: event.id });
      return { ok: true, rendering, effect: 'sent' };
    },
  });
  const armed = resolveRendering(renderings, 'http', { tier: 'private', armedKey: 'k' });
  assert.equal(armed.send({ id: 'e1' }).ok, true);
  assert.deepEqual(seen, [{ rendering: 'http', id: 'e1' }]);
});

test('an unknown rendering is a refusal', () => {
  assert.throws(
    () => resolveRendering(createRenderings(), 'carrier-pigeon', {}),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_rendering',
  );
});
