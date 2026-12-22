import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CODES, PREFIX, PipeRefusal, readJsonFile, refuse } from '../src/refusals.mjs';

const root = new URL('..', import.meta.url).pathname;
const spec = JSON.parse(readFileSync(join(root, 'spec', 'refusals.json'), 'utf8'));
const registered = new Set(Object.keys(spec.codes));

test('the vocabulary is one prefix, one shape, and no duplicate key', () => {
  assert.equal(PREFIX, spec.prefix);
  for (const code of registered) {
    assert.match(code, /^[a-z][a-z0-9_]*$/, `${code} is snake_case and lowercase`);
    assert.ok(spec.codes[code].length > 0, `${code} says what it refuses`);
  }
  assert.equal(CODES.length, registered.size, 'CODES is the spec, key for key');
});

// The engine's promise is that a refusal never invents a code. The runtime keeps
// half of it - an unregistered code is mapped to `unregistered_code`, so a typo
// cannot be logged as a finding - but the typo survives only as a detail string,
// discovered when that path first runs. This sweep is the other half: a literal
// code in the source that the vocabulary does not carry fails here instead.
test('every literal refusal code in the source is registered', () => {
  const files = ['bin/cli.mjs', ...readdirSync(join(root, 'src')).filter((f) => f.endsWith('.mjs')).map((f) => join('src', f))];
  const invented = [];
  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8');
    for (const match of text.matchAll(/refuse\(\s*['"]([a-z][a-z0-9_]*)['"]/g)) {
      if (!registered.has(match[1])) invented.push(`${file}: ${match[1]}`);
    }
  }
  assert.deepEqual(invented, [], `refuse() with a code the spec does not carry: ${invented.join(', ')}`);
});

test('a code the vocabulary does not carry becomes unregistered_code, and keeps the typo', () => {
  const error = new PipeRefusal('not_a_code', 'somewhere');
  assert.equal(error.registered, false);
  assert.equal(error.code, 'unregistered_code');
  assert.equal(error.message, `${PREFIX}unregistered_code: not_a_code: somewhere`);
  assert.equal(error.toJSON().code, `${PREFIX}unregistered_code`);
});

test('a registered code travels whole: prefix once, detail after the code', () => {
  const error = new PipeRefusal('bad_event', '/tmp/events.json: no such file');
  assert.equal(error.registered, true);
  assert.equal(error.code, 'bad_event');
  assert.equal(error.message, `${PREFIX}bad_event: /tmp/events.json: no such file`);
  assert.deepEqual(error.toJSON(), {
    ok: false,
    code: `${PREFIX}bad_event`,
    detail: '/tmp/events.json: no such file',
  });
  assert.equal(error.detail, '/tmp/events.json: no such file');
});

test('refuse throws, so a caller cannot continue past a refusal', () => {
  assert.throws(() => refuse('bad_event', 'why'), (error) => error instanceof PipeRefusal && error.code === 'bad_event');
});

test('a refusal code that is not a string is named, not thrown', () => {
  const symbol = new PipeRefusal(Symbol('code'));
  assert.equal(symbol.code, 'unregistered_code');
  assert.equal(symbol.registered, false);
  assert.match(symbol.message, /Symbol\(code\)/);
  const bigint = new PipeRefusal(10n, 'detail');
  assert.match(bigint.message, /10n: detail/);
});

test('a detail that is not printable is still a refusal, not a TypeError', () => {
  const symbol = new PipeRefusal('bad_event', Symbol('why'));
  assert.equal(symbol.code, 'bad_event');
  assert.equal(typeof symbol.detail, 'string');
  assert.match(symbol.message, /Symbol\(why\)/);

  const bigint = new PipeRefusal('bad_event', 10n);
  assert.equal(bigint.detail, '10n');
});

test('a JSON file read is bounded and refuses a limit it cannot use', () => {
  const file = join(root, 'spec', 'refusals.json');
  assert.throws(
    () => readJsonFile(file, 'bad_usage', { maxBytes: 1 }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_usage' && /larger than 1/.test(error.detail),
  );
  assert.throws(
    () => readJsonFile(file, 'bad_usage', { maxBytes: 0 }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_usage',
  );
  assert.throws(
    () => readJsonFile(file, 'bad_usage', { maxBytes: Symbol('limit') }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_usage',
  );
});

test('a JSON file read refuses a path that is not a regular file', () => {
  if (!existsSync('/dev/zero')) return;
  assert.throws(
    () => readJsonFile('/dev/zero', 'bad_usage'),
    (error) => error instanceof PipeRefusal && error.code === 'bad_usage' && /not a regular file/.test(error.detail),
  );
});

test('a JSON file read stops at its limit even when the size the stat reports is zero', () => {
  if (!existsSync('/proc/self/cmdline')) return;
  assert.throws(
    () => readJsonFile('/proc/self/cmdline', 'bad_usage', { maxBytes: 1 }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_usage' && /larger than 1/.test(error.detail),
  );
});
