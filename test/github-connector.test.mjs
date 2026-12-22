import test from 'node:test';
import assert from 'node:assert/strict';

import github from '../connectors/github-rest/index.js';
import { PipeRefusal } from '../src/refusals.mjs';

// The connector is where a caller's path becomes a destination, and the token
// travels with the request. These are the cases where the path chose the host.
const event = (payload) => ({ id: 'e1', key: 'k', class: 'read', seq: 0, payload });
const refuses = (payload, code, base) => assert.throws(
  () => github.build({ event: event(payload), token: 'ghp_secret', base }),
  (error) => error instanceof PipeRefusal && error.code === code,
);

test('a path that names a host is refused, because the token would follow it', () => {
  for (const path of ['https://evil.example/steal', '//evil.example/steal', 'http://evil.example', 'file:///etc/passwd', 'javascript:alert(1)', 'repos/x']) {
    refuses({ path }, 'off_origin_request');
  }
  refuses({ path: 42 }, 'bad_event');
  refuses({ path: '/repos\r\nHost: evil' }, 'bad_event');
  refuses({ path: '/repos/acme' }, 'bad_usage', 'file:///etc/passwd');
});

test('a path that climbs out of the base prefix is refused', () => {
  refuses({ path: '/../admin' }, 'off_origin_request', 'https://ghe.example/api/v3');
  refuses({ path: '/repos/../../../admin' }, 'off_origin_request', 'https://ghe.example/api/v3');
});

test('a base path is kept, so an Enterprise API keeps its prefix', () => {
  const request = github.build({
    event: event({ path: '/repos/acme/widgets' }),
    base: 'https://ghe.example/api/v3',
    token: 'ghp_secret',
  });
  assert.equal(request.url, 'https://ghe.example/api/v3/repos/acme/widgets');
  assert.equal(request.headers.authorization, 'Bearer ghp_secret');
});

test('a normal request is shaped as it always was', () => {
  const request = github.build({ event: event({ path: '/repos/acme/widgets', method: 'patch' }), token: 'ghp_secret' });
  assert.equal(request.url, 'https://api.github.com/repos/acme/widgets');
  assert.equal(request.method, 'PATCH');
  assert.equal(request.headers.accept, 'application/vnd.github+json');
  assert.equal(request.body, null);
});

test('a method that is really a request line is refused', () => {
  refuses({ path: '/x', method: 'GET /x HTTP/1.1\r\nHost: evil' }, 'bad_event');
  refuses({ path: '/x', method: 'CONNECT' }, 'bad_event');
  refuses({ path: '/x', method: 'TRACE' }, 'bad_event');
  refuses({ path: '/x', method: {} }, 'bad_event');
});

test('an etag that would split the request is refused, never set as If-None-Match', () => {
  refuses({ path: '/x', etag: '"a"\r\nx-evil: 1' }, 'bad_event');
  refuses({ path: '/x', etag: '"a"\n' }, 'bad_event');
  refuses({ path: '/x', etag: { a: 1 } }, 'bad_event');

  const request = github.build({ event: event({ path: '/x', etag: 'W/"abc"' }) });
  assert.equal(request.headers['if-none-match'], 'W/"abc"');
});

test('no token means no authorization header, rather than an empty one', () => {
  const request = github.build({ event: event({ path: '/x' }) });
  assert.equal(request.headers.authorization, undefined);
});

test('a transport is required to send, and is refused rather than defaulted', () => {
  assert.throws(
    () => github.send({ request: {}, transport: null }),
    (error) => error instanceof PipeRefusal && error.code === 'unimplemented_transport',
  );
  assert.throws(
    () => github.send({ request: null, transport: () => null }),
    (error) => error instanceof PipeRefusal && error.code === 'bad_event',
  );
});


test('a connector options object and a value it cannot print are refusals', () => {
  const code = (expected) => (error) => error instanceof PipeRefusal && error.code === expected;
  assert.throws(() => github.build(null), code('bad_usage'));
  assert.throws(() => github.send(null), code('bad_usage'));
  assert.throws(() => github.build({ event: event({ path: '/x' }), base: Symbol('base') }), code('bad_usage'));
  assert.throws(() => github.build({ event: event({ path: '/x', method: Symbol('method') }) }), code('bad_event'));
});
