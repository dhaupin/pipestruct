// The premise this engine exists for: a brain writing state to a forge is
// many writes a second against a service that treats that as abuse. Whether a
// write may be merged, squashed or must all happen is the difference between
// staying under the limit and being told to wait, so the classifier is tested
// as data: every class, and the safe default for a route nobody classified.

import assert from 'node:assert/strict';
import test from 'node:test';

import { OP_CLASS } from '../src/contract.mjs';
import { classifyOperation, retryAfterOf } from '../connectors/github-rest/classify.js';

const cls = (method, path) => classifyOperation({ method, path }).class;

test('a read is a read, because a 304 costs no quota', () => {
  assert.equal(cls('GET', '/repos/o/r/issues'), OP_CLASS.READ);
  assert.equal(cls('HEAD', '/repos/o/r/issues/1'), OP_CLASS.READ);
  assert.equal(cls('get', '/repos/o/r'), OP_CLASS.READ);
});

test('every call that is an artifact is serial', () => {
  assert.equal(cls('POST', '/repos/o/r/issues'), OP_CLASS.SERIAL);
  assert.equal(cls('POST', '/repos/o/r/issues/1/comments'), OP_CLASS.SERIAL);
  assert.equal(cls('POST', '/repos/o/r/pulls'), OP_CLASS.SERIAL);
  assert.equal(cls('PUT', '/repos/o/r/pulls/1/merge'), OP_CLASS.SERIAL);
  assert.equal(cls('POST', '/repos/o/r/actions/workflows/ci.yml/dispatches'), OP_CLASS.SERIAL);
  assert.equal(cls('POST', '/repos/o/r/releases'), OP_CLASS.SERIAL);
  assert.equal(cls('POST', '/repos/o/r/git/refs'), OP_CLASS.SERIAL);
  assert.equal(cls('PATCH', '/repos/o/r/git/refs/heads/main'), OP_CLASS.SERIAL);
});

test('last-write-wins edits are coalescible', () => {
  assert.equal(cls('PATCH', '/repos/o/r/issues/1'), OP_CLASS.COALESCIBLE);
  assert.equal(cls('PATCH', '/repos/o/r/pulls/1'), OP_CLASS.COALESCIBLE);
  assert.equal(cls('PUT', '/repos/o/r/issues/1/labels'), OP_CLASS.COALESCIBLE);
  assert.equal(cls('DELETE', '/repos/o/r/issues/1/labels/wip'), OP_CLASS.COALESCIBLE);
  assert.equal(cls('PUT', '/repos/o/r/contents/docs/x.md'), OP_CLASS.COALESCIBLE);
  assert.equal(cls('DELETE', '/repos/o/r/contents/docs/x.md'), OP_CLASS.COALESCIBLE);
  assert.equal(cls('PUT', '/repos/o/r/issues/1/lock'), OP_CLASS.COALESCIBLE);
});

test('adding labels is squashable, because N adds are one call with the union', () => {
  assert.equal(cls('POST', '/repos/o/r/issues/1/labels'), OP_CLASS.SQUASHABLE);
});

test('a review, a check run and a commit status are artifacts too', () => {
  assert.equal(cls('POST', '/repos/o/r/pulls/1/reviews'), OP_CLASS.SERIAL);
  assert.equal(cls('POST', '/repos/o/r/pulls/1/comments'), OP_CLASS.SERIAL);
  assert.equal(cls('POST', '/repos/o/r/check-runs'), OP_CLASS.SERIAL);
  assert.equal(cls('POST', '/repos/o/r/statuses/abc'), OP_CLASS.SERIAL);
  assert.equal(cls('POST', '/repos/o/r/git/tags'), OP_CLASS.SERIAL);
});

test('the key names the write, not the endpoint family', () => {
  const key = (method, path) => classifyOperation({ method, path }).key;
  assert.equal(key('PATCH', '/repos/o/r/issues/7'), 'issue:o/r#7');
  assert.equal(key('PATCH', '/repos/o/r/pulls/7'), 'pull:o/r#7');
  assert.equal(key('PUT', '/repos/o/r/contents/docs/a.md?ref=main'), 'file:o/r:main:docs/a.md');
  assert.equal(key('PUT', '/repos/o/r/contents/docs/a.md?ref=feature'), 'file:o/r:feature:docs/a.md');
  assert.equal(key('PUT', '/repos/o/r/contents/docs/a.md'), 'file:o/r:HEAD:docs/a.md');
  assert.equal(key('DELETE', '/repos/o/r/issues/7/labels/wip'), 'label:o/r#7:wip');
  // Replacing a set and adding to it must not share a key, or one loses the other.
  assert.equal(key('PUT', '/repos/o/r/issues/7/labels'), 'labels:o/r#7');
  assert.equal(key('POST', '/repos/o/r/issues/7/labels'), 'labeladd:o/r#7');
  // Nothing merges a read or a serial write, so neither has a key.
  assert.equal(key('GET', '/repos/o/r/issues/7'), null);
  assert.equal(key('POST', '/repos/o/r/issues/7/comments'), null);
  assert.equal(key('POST', '/repos/o/r/something/new'), null);
});

test('a query string does not change the class', () => {
  assert.equal(cls('PATCH', '/repos/o/r/issues/1?state=closed'), OP_CLASS.COALESCIBLE);
});

test('an unrecognised write is serial, because a dropped write is lost data', () => {
  assert.equal(cls('POST', '/repos/o/r/something/new'), OP_CLASS.SERIAL);
  assert.equal(cls('DELETE', '/repos/o/r/issues/1'), OP_CLASS.SERIAL);
});

test('a method GitHub does not write with is refused', () => {
  assert.throws(() => classifyOperation({ method: 'TRACE', path: '/repos/o/r' }), (error) => error.code === 'bad_event');
  assert.throws(() => classifyOperation({ method: ['POST'], path: '/repos/o/r' }), (error) => error.code === 'bad_event');
  assert.throws(() => classifyOperation({ method: 'POST', path: null }), (error) => error.code === 'bad_event');
});

test('the forge\'s retry-after is a deferral, not a failure', () => {
  assert.equal(retryAfterOf({ status: 429, headers: { 'retry-after': '30' } }), 30);
  assert.equal(retryAfterOf({ status: 403, headers: { 'Retry-After': '7' } }), 7);
});

test('a primary limit is read from the reset epoch', () => {
  const response = { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1000' } };
  assert.equal(retryAfterOf(response, 980), 20);
});

test('a response that is not a throttle has no backoff', () => {
  assert.equal(retryAfterOf({ status: 200 }), null);
  assert.equal(retryAfterOf({ status: 404, headers: { 'retry-after': '30' } }), null);
  assert.equal(retryAfterOf({ status: 429 }), null);
  assert.equal(retryAfterOf({ status: 429, headers: { 'retry-after': 'soon' } }), null);
  assert.equal(retryAfterOf({ status: 403, headers: { 'x-ratelimit-remaining': '5', 'x-ratelimit-reset': '1000' } }), null);
});

test('a shaped response is not a throttle either', () => {
  assert.equal(retryAfterOf({ status: 429, headers: { 'retry-after': ['30'] } }), null);
  assert.equal(retryAfterOf({ status: 429, headers: 'nope' }), null);
});
