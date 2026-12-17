import test from 'node:test';
import assert from 'node:assert/strict';

import { OP_CLASS, VERDICT } from '../src/contract.mjs';
import { createBudget } from '../src/levers.mjs';
import { runPipe } from '../src/harness.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import secretScan from '../packs/public/pipe-secret-scan/index.js';

const event = (payload, id = 'e1') => ({
  id,
  key: 'repo:file',
  class: OP_CLASS.SERIAL,
  seq: 0,
  payload,
});

const refused = (error) => error instanceof PipeRefusal && error.code === 'secret_in_payload';

// Real shapes, assembled so the fixture is not a scannable literal in this
// repository. The scan is the thing under test, not the test file.
const SECRETS = {
  github_token: `ghp_${'a'.repeat(36)}`,
  github_pat: `github_pat_${'b'.repeat(24)}`,
  openai_key: `sk-${'c'.repeat(24)}`,
  aws_access_key: `AKIA${'D'.repeat(16)}`,
  slack_token: `xoxb-${'1234567890'.repeat(2)}`,
  private_key: '-----BEGIN RSA PRIVATE KEY-----',
  jwt: `eyJ${'e'.repeat(10)}.eyJ${'f'.repeat(10)}.${'g'.repeat(10)}`,
};

test('every named credential shape is refused, wherever it sits in the payload', () => {
  for (const [name, secret] of Object.entries(SECRETS)) {
    assert.throws(
      () => secretScan.decide({ event: event({ body: { text: `token ${secret}` } }), state: new Map() }),
      refused,
      `${name} was not refused`,
    );
  }
});

test('a nested secret is found and the path is reported', () => {
  assert.throws(
    () => secretScan.decide({ event: event({ body: { items: [{ note: SECRETS.github_token }] } }), state: new Map() }),
    (error) => refused(error) && /payload\.body\.items\[0\]\.note/.test(error.message),
  );
});

test('the refusal names the shape and never the value', () => {
  try {
    secretScan.decide({ event: event({ token: SECRETS.github_token }), state: new Map() });
    assert.fail('the secret was not refused');
  } catch (error) {
    assert.equal(error.code, 'secret_in_payload');
    assert.match(error.message, /github_token/);
    assert.ok(!error.message.includes(SECRETS.github_token), 'the refusal echoed the secret');
    assert.ok(!JSON.stringify(error.toJSON()).includes(SECRETS.github_token), 'toJSON echoed the secret');
  }
});

test('a clean payload is held and forwarded', () => {
  const decided = secretScan.decide({
    event: event({ body: { text: 'a memory record with no credential in it' } }),
    state: new Map(),
  });
  assert.equal(decided.verdict, VERDICT.HELD);
  assert.equal(decided.reason, 'no credential shape in the payload');
});

test('a payload shaped to dodge the scan is refused rather than passed', () => {
  let deep = { leaf: 'clean' };
  for (let i = 0; i < 10; i += 1) deep = { nested: deep };
  assert.throws(
    () => secretScan.decide({ event: event(deep), state: new Map() }),
    (error) => error instanceof PipeRefusal && error.code === 'unscannable_payload',
  );
});

test('a buffer payload is scanned as text rather than skipped', () => {
  assert.throws(
    () => secretScan.decide({ event: event({ blob: Buffer.from(SECRETS.aws_access_key) }), state: new Map() }),
    refused,
  );
});

test('the refusal stops the run before anything is forwarded', () => {
  assert.throws(
    () =>
      runPipe({
        pack: secretScan,
        events: [event({ body: SECRETS.openai_key })],
        rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
        budget: createBudget(5),
        tier: 'private',
      }),
    refused,
  );
});
