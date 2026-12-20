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

// RFC 9110 field-name (a token) and field-value. A name carrying a colon, a
// space, or a CR is not a header - it is an attempt to write one. A value
// carrying CR, LF, or NUL ends the header, and whatever follows arrives as a
// header of the caller's choosing. Both are refused here rather than forwarded,
// because this pack is the last place that still knows the difference between
// one header and two.
const FIELD_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const FIELD_VALUE = /^[\t\x20-\x7e\x80-\xff]*$/;

const assertSendable = (id, headers) => {
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) {
    refuse('bad_event', `${id} carries headers that are not an object`);
  }
  const names = new Set();
  for (const [key, value] of Object.entries(headers)) {
    if (!FIELD_NAME.test(key)) {
      refuse('unsafe_header_policy', `${id} carries a header name that cannot be sent: ${JSON.stringify(key)}`);
    }
    if (!['string', 'number', 'boolean'].includes(typeof value)) {
      refuse('bad_event', `${id} carries a non-scalar value for ${key.toLowerCase()}`);
    }
    if (!FIELD_VALUE.test(String(value))) {
      refuse('unsafe_header_policy', `${id} carries a control character in ${key.toLowerCase()}, which would split the response`);
    }
    // Two spellings of one name is not two headers, it is an ambiguous response:
    // a transport that keeps the first and a check that reads the last disagree
    // about the policy, and the wildcard-with-credentials refusal is exactly the
    // check that would be read from the wrong one.
    const folded = key.toLowerCase();
    if (names.has(folded)) {
      refuse('unsafe_header_policy', `${id} sends ${folded} more than once under different casing`);
    }
    names.add(folded);
  }
};

export default {
  id: 'pipe-header-policy',
  title: 'browser header policy',
  properties: [2, 5],

  appliesTo(event) {
    return event.class === OP_CLASS.READ && !!event.payload?.headers;
  },

  decide({ event }) {
    assertSendable(event.id, event.payload?.headers);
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
