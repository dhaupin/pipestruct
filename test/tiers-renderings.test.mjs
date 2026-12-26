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
  assert.throws(
    () => assertRendering('staging', Symbol('http'), { dials: true }),
    (error) => error instanceof PipeRefusal && error.code === 'staging_dials',
    'a rendering name a refusal cannot print is still a refusal',
  );
});

test('a rendering is read once, so dials cannot answer the staging gate and the unarmed check differently', () => {
  let reads = 0;
  const rendering = {
    get dials() {
      reads += 1;
      return reads === 1 ? false : true;
    },
    send: () => ({ ok: true }),
  };
  const resolved = resolveRendering({ custom: rendering }, 'custom', { tier: 'staging', armedKey: 'k' });
  assert.equal(resolved.dials, false);
  assert.equal(reads, 1);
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
  assert.throws(
    () => resolveRendering(createRenderings(), { toString: 'x' }, {}),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_rendering',
  );
});

test('a rendering is its own property, and the file rendering needs a named write', () => {
  const inherited = { toString: () => 'not a rendering' };
  assert.throws(
    () => resolveRendering(inherited, 'toString', {}),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_rendering',
  );
  const renderings = createRenderings();
  const file = resolveRendering(renderings, 'file', { tier: 'private' });
  assert.throws(() => file.send({ id: 'e1', key: '', payload: {} }), (error) => error.code === 'bad_event');
  assert.throws(() => file.send({ id: 'e1', key: 7, payload: {} }), (error) => error.code === 'bad_event');
  assert.throws(() => createRenderings({ files: null }), (error) => error.code === 'bad_usage');
});

// A rendering is a door the payload crosses, and `virtual` counts the bytes it
// would have carried with `JSON.stringify`. A cycle or a `BigInt` threw a
// TypeError out of that count - a stack trace where the frame promises a code,
// on a public function, after #40 had already made the same payload a refusal
// at the plan. One helper, one answer, at every door.
test('a rendering refuses a payload JSON cannot carry, naming the event', async () => {
  const { createRenderings } = await import('../src/renderings.mjs');
  const circular = { id: 'loop', payload: {} };
  circular.payload.self = circular.payload;

  for (const [event, why] of [[circular, /cannot be serialized/], [{ id: 'big', payload: { n: 1n } }, /cannot be serialized/]]) {
    assert.throws(
      () => createRenderings().virtual.send(event),
      (error) => error instanceof PipeRefusal && error.code === 'bad_event' && why.test(error.detail) && error.detail.startsWith(event.id),
    );
  }
});

test('a rendering still counts the bytes of a payload JSON can carry', async () => {
  const { createRenderings } = await import('../src/renderings.mjs');
  assert.equal(createRenderings().virtual.send({ id: 'ok', payload: { a: 1 } }).bytes, 7);
  assert.equal(createRenderings().virtual.send({ id: 'none' }).bytes, 0);
  // UTF-8 bytes, not UTF-16 code units: the port counted the escaped form of
  // this same payload as 18, so one event list recorded two sizes.
  assert.equal(createRenderings().virtual.send({ id: 'accent', payload: { title: 'é' } }).bytes, 14);
});

test('a renderings table is frozen, so a virtual rendering cannot be swapped for a dialing one', () => {
  const renderings = createRenderings();
  assert.throws(() => { renderings.virtual = renderings.http; }, TypeError);
  assert.throws(() => { renderings.virtual.dials = true; }, TypeError);
});

test('a rendering lookup whose property throws is unknown_rendering, not a TypeError', () => {
  const renderings = { get http() { throw new Error('boom'); } };
  assert.throws(
    () => resolveRendering(renderings, 'http'),
    (error) => error instanceof PipeRefusal && error.code === 'unknown_rendering',
  );
});

test('the file rendering records a copy, not the caller payload', () => {
  const files = new Map();
  const event = { id: 'e1', key: 'k', payload: { v: 1 } };
  createRenderings({ files }).file.send(event);
  event.payload.v = 2;
  assert.deepEqual(files.get('k'), { v: 1 });
});
