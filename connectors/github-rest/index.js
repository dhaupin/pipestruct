import { assertOptions, refuse, show } from '../../src/refusals.mjs';

// The methods a GitHub REST request may carry. Anything else - a method with a
// space in it, a method that is really a request line - is refused rather than
// handed to a transport that might be literal about it.
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
// A field value carrying CR, LF or NUL ends the header it is in, and what
// follows arrives as a header nobody asked for.
const UNSENDABLE = /[\u0000-\u001f\u007f]/;

export default {
  id: 'github-rest',
  title: 'GitHub REST request shape',
  dials: true,

  build(options = {}) {
    const { event, base = 'https://api.github.com', token = null } = assertOptions(options, 'github-rest build');
    if (!event || typeof event !== 'object') {
      refuse('bad_event', 'github-rest needs an event to build a request from');
    }
    let baseUrl;
    try {
      baseUrl = new URL(base);
    } catch {
      refuse('bad_usage', `${show(base)} is not a base URL`);
    }
    if (baseUrl.protocol !== 'http:' && baseUrl.protocol !== 'https:') {
      refuse('bad_usage', `${show(base)} is not an HTTP base URL`);
    }
    const path = event.payload?.path ?? '/';
    if (typeof path !== 'string') {
      refuse('bad_event', `${event.id}: path must be a string`);
    }
    if (UNSENDABLE.test(path)) {
      refuse('bad_event', `${event.id}: path carries a control character and cannot be sent as a request line`);
    }
    // The token travels with this request, so the request may not name a host.
    // An absolute URL or a protocol-relative one resolves off the base and the
    // credential follows it, which is the whole of the attack.
    if (!path.startsWith('/') || path.startsWith('//')) {
      refuse('off_origin_request', `${event.id}: path ${JSON.stringify(path)} does not start with a single /`);
    }
    // The base's own path is kept: a GitHub Enterprise API lives under one
    // (/api/v3), and a leading / in the event path would otherwise replace it.
    const prefix = baseUrl.pathname.replace(/\/+$/, '');
    const url = new URL(`${prefix}${path}`, baseUrl.origin);
    if (url.origin !== baseUrl.origin) {
      refuse('off_origin_request', `${event.id}: path ${JSON.stringify(path)} resolves to ${url.origin}`);
    }
    // `..` segments normalise, and a path that climbs out of the prefix is a
    // request to a route the connector was not pointed at.
    if (prefix && !url.pathname.startsWith(`${prefix}/`) && url.pathname !== prefix) {
      refuse('off_origin_request', `${event.id}: path ${JSON.stringify(path)} climbs out of ${prefix}`);
    }

    const rawMethod = event.payload?.method ?? 'GET';
    if (typeof rawMethod !== 'string') {
      refuse('bad_event', `${event.id}: method ${show(rawMethod)} is not a GitHub REST method`);
    }
    const method = rawMethod.toUpperCase();
    if (!METHODS.has(method)) {
      refuse('bad_event', `${event.id}: method ${JSON.stringify(method)} is not a GitHub REST method`);
    }

    const headers = { accept: 'application/vnd.github+json' };
    // The token is the one value here that is a secret, so it is held to the
    // same rule as the etag below and one more: a credential that is not a
    // non-empty string cannot be sent, and a truthiness test would have dropped
    // `0` silently and written `[object Object]` into a header.
    if (token !== undefined && token !== null) {
      if (typeof token !== 'string' || token.length === 0 || UNSENDABLE.test(token)) {
        refuse('bad_tenant', `${event.id}: the token cannot be sent as an Authorization header`);
      }
      headers.authorization = `Bearer ${token}`;
    }
    const etag = event.payload?.etag;
    if (etag !== undefined && etag !== null) {
      if (typeof etag !== 'string' || UNSENDABLE.test(etag)) {
        refuse('bad_event', `${event.id}: etag cannot be sent as If-None-Match`);
      }
      if (etag.length > 0) headers['if-none-match'] = etag;
    }

    return {
      method,
      url: url.toString(),
      headers,
      body: event.payload?.body ?? null,
    };
  },

  send(options = {}) {
    const { request, transport } = assertOptions(options, 'github-rest send');
    if (typeof transport !== 'function') {
      refuse('unimplemented_transport', 'github-rest needs an injected transport');
    }
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      refuse('bad_event', 'github-rest needs a request to send');
    }
    return transport({ rendering: 'forge', request });
  },
};
