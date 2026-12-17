import { refuse } from '../../src/refusals.mjs';

export default {
  id: 'github-rest',
  title: 'GitHub REST request shape',
  dials: true,

  build({ event, base = 'https://api.github.com', token = null }) {
    const path = event.payload?.path ?? '/';
    const url = new URL(path, base);
    const headers = { accept: 'application/vnd.github+json' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (event.payload?.etag) headers['if-none-match'] = event.payload.etag;

    return {
      method: event.payload?.method ?? 'GET',
      url: url.toString(),
      headers,
      body: event.payload?.body ?? null,
    };
  },

  send({ request, transport }) {
    if (typeof transport !== 'function') {
      refuse('unimplemented_transport', 'github-rest needs an injected transport');
    }
    return transport({ rendering: 'forge', request });
  },
};
