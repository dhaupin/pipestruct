import { createServer } from 'node:http';

import { assertOptions, refuse } from '../../src/refusals.mjs';

// The frame writes these last, so a pipe may shape a response but cannot
// serve one without a policy. That ordering is the mitigation: a pack that
// forgets a header cannot remove the baseline, because it never sees the
// response after this point.
export const DEFAULT_HEADERS = Object.freeze({
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'geolocation=(), camera=(), microphone=()',
});

export default {
  id: 'http',
  title: 'the HTTP serving frame',
  headers: DEFAULT_HEADERS,

  bind(options = {}) {
    const { registry, port = 0, host = '127.0.0.1' } = assertOptions(options, 'srv/http bind');
    if (!registry || typeof registry.has !== 'function') {
      refuse('bad_usage', 'srv/http needs a registry with has()');
    }
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      refuse('bad_usage', `a port is 0 through 65535, got ${port}`);
    }
    if (typeof host !== 'string' || host.length === 0) {
      refuse('bad_usage', 'a host is a non-empty name');
    }

    const server = createServer((req, res) => {
      const send = (status, body) => {
        const text = JSON.stringify(body);
        res.writeHead(status, {
          ...DEFAULT_HEADERS,
          'content-type': 'application/json; charset=utf-8',
          'content-length': Buffer.byteLength(text),
        });
        res.end(text);
      };

      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      if (url.pathname === '/healthz') {
        return send(200, { ok: true, pipes: registry.list().length });
      }

      const match = url.pathname.match(/^\/pipe\/([\w.-]+)$/);
      if (!match) return send(404, { ok: false, reason: 'no such route' });
      if (!registry.has(match[1])) return send(404, { ok: false, reason: `no pipe ${match[1]}` });
      return send(200, { ok: true, pipe: match[1] });
    });

    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        resolve({
          server,
          host,
          port: server.address().port,
          close: () => new Promise((done) => server.close(done)),
        });
      });
    });
  },
};
