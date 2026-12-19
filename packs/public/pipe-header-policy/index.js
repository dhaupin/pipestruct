import { ACTION, OP_CLASS, VERDICT, decision } from '../../../src/contract.mjs';
import { refuse } from '../../../src/refusals.mjs';

const BASELINE = Object.freeze({
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
});

const HTML_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const lower = (headers) => {
  const map = new Map();
  for (const [key, value] of Object.entries(headers)) map.set(key.toLowerCase(), value);
  return map;
};

export default {
  id: 'pipe-header-policy',
  title: 'browser header policy',
  properties: [2, 5],

  appliesTo(event) {
    return event.class === OP_CLASS.READ && !!event.payload?.headers;
  },

  decide({ event }) {
    const headers = { ...(event.payload?.headers ?? {}) };
    const seen = lower(headers);

    // A wildcard origin with credentials is a policy that cannot work: the
    // browser refuses it, and a proxy that rewrites one header and not the
    // other turns the refusal into a hole. Fail closed rather than forward.
    const origin = seen.get('access-control-allow-origin');
    const credentials = String(seen.get('access-control-allow-credentials') ?? '').toLowerCase();
    if (origin === '*' && credentials === 'true') {
      refuse('unsafe_header_policy', `${event.id} sends wildcard origin with credentials`);
    }

    const added = [];
    for (const [key, value] of Object.entries(BASELINE)) {
      if (!seen.has(key)) {
        headers[key] = value;
        added.push(key);
      }
    }

    const type = String(seen.get('content-type') ?? '').toLowerCase();
    if (type.includes('text/html') && !seen.has('content-security-policy')) {
      headers['content-security-policy'] = HTML_CSP;
      added.push('content-security-policy');
    }

    if (added.length > 0) {
      return decision({
        verdict: VERDICT.SHAPED,
        action: ACTION.FORWARD,
        reason: `added ${added.join(', ')}`,
        key: event.key,
        extra: { headers },
      });
    }

    // Present is not the same as sound. The policy is left alone, because a
    // pipe does not silently tighten a caller's CSP, but the receipt says so.
    const csp = String(seen.get('content-security-policy') ?? '');
    const note = /unsafe-(inline|eval)/.test(csp) ? ' (csp carries an unsafe directive)' : '';

    return decision({
      verdict: VERDICT.HELD,
      action: ACTION.FORWARD,
      reason: `policy already present${note}`,
      key: event.key,
      extra: { headers },
    });
  },
};
