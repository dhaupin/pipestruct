import test from 'node:test';
import assert from 'node:assert/strict';

import { OP_CLASS, VERDICT } from '../src/contract.mjs';
import { createBudget } from '../src/levers.mjs';
import { runPipe } from '../src/harness.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { audit } from '../src/trace.mjs';
import headerPack from '../packs/public/pipe-header-policy/index.js';

const response = (id, headers, key = 'page:index') => ({
  id,
  key,
  class: OP_CLASS.READ,
  seq: 0,
  payload: { headers },
});

test('a response leaves with the baseline headers and says which it added', () => {
  const decided = headerPack.decide({ event: response('r1', {}), state: new Map() });
  assert.equal(decided.verdict, VERDICT.SHAPED);
  assert.match(decided.reason, /added .*x-content-type-options/);
  assert.equal(decided.extra.headers['x-content-type-options'], 'nosniff');
  assert.equal(decided.extra.headers['referrer-policy'], 'no-referrer');
});

test('an HTML response without a policy gets one, and a JSON response does not', () => {
  const html = headerPack.decide({ event: response('r2', { 'content-type': 'text/html' }), state: new Map() });
  assert.match(html.extra.headers['content-security-policy'], /default-src 'self'/);
  assert.match(html.extra.headers['content-security-policy'], /frame-ancestors 'none'/);

  const json = headerPack.decide({ event: response('r3', { 'content-type': 'application/json' }), state: new Map() });
  assert.equal(json.extra.headers['content-security-policy'], undefined);
});

test('a CORS pair that cannot work is refused, never forwarded', () => {
  const event = response('r4', {
    'access-control-allow-origin': '*',
    'access-control-allow-credentials': 'true',
  });
  assert.throws(
    () => headerPack.decide({ event, state: new Map() }),
    (error) => error instanceof PipeRefusal && error.code === 'unsafe_header_policy',
  );
});

test('a wildcard origin without credentials is a normal public response', () => {
  const decided = headerPack.decide({
    event: response('r5', { 'access-control-allow-origin': '*' }),
    state: new Map(),
  });
  assert.equal(decided.verdict, VERDICT.SHAPED);
});

test('a complete policy is left alone, and a weak one is named without being rewritten', () => {
  const complete = {
    'content-type': 'text/html',
    'content-security-policy': "default-src 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
  };
  const held = headerPack.decide({ event: response('r6', complete), state: new Map() });
  assert.equal(held.verdict, VERDICT.HELD);
  assert.equal(held.extra.headers['content-security-policy'], "default-src 'none'");

  const weak = headerPack.decide({
    event: response('r7', { ...complete, 'content-security-policy': "default-src 'self' 'unsafe-inline'" }),
    state: new Map(),
  });
  assert.equal(weak.verdict, VERDICT.HELD);
  assert.match(weak.reason, /unsafe directive/);
  assert.match(weak.extra.headers['content-security-policy'], /unsafe-inline/);
});

test('the pack only claims responses, not requests', () => {
  assert.equal(headerPack.appliesTo(response('r8', {})), true);
  assert.equal(headerPack.appliesTo({ id: 'x', class: OP_CLASS.READ, payload: {} }), false);
  assert.equal(headerPack.appliesTo({ id: 'y', class: OP_CLASS.SERIAL, payload: { headers: {} } }), false);
});

test('a run through the harness keeps the headers and audits clean', () => {
  const result = runPipe({
    pack: headerPack,
    events: [response('r9', { 'content-type': 'text/html' }, 'page:index')],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'staging' }),
    budget: createBudget(5),
    tier: 'staging',
  });

  assert.equal(result.receipts.length, 1);
  assert.equal(result.receipts[0].verdict, VERDICT.SHAPED);
  assert.equal(audit(result.trace).ok, true);
});
