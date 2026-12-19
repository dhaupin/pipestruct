import { OP_CLASS } from '../../src/contract.mjs';
import { refuse } from '../../src/refusals.mjs';

// GitHub's REST surface does not say which of its writes may be merged and
// which must all happen. That distinction is the whole difference between a
// brain that writes state and a brain that gets the token throttled, so it
// lives here as data rather than in every caller's head.
//
// The four classes are the engine's:
//
//   read        repeating it is free, and a conditional request costs no quota
//   squashable  many calls collapse into one call with the same result
//   coalescible last write wins on the key, so the intermediate ones can go
//   serial      every call is an artifact; dropping one loses something
//
// The default for a write we do not recognise is serial. That is the safe
// direction: a slow write is a latency problem, a dropped write is a lost
// comment, issue or release.
// Each rule carries the merge key as well as the class, because a class
// without a key cannot be acted on: "coalescible" says the intermediate writes
// may go, and the key says which writes are the same write. The keys are
// deliberately distinct across endpoints that look alike but do not compose —
// replacing a label set and adding to one share no key, so a replace followed
// by an add is two calls in order rather than one that loses the replace.
const RULES = Object.freeze([
  {
    methods: ['PUT'],
    pattern: /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/labels$/,
    class: OP_CLASS.COALESCIBLE,
    key: (m) => `labels:${m[1]}/${m[2]}#${m[3]}`,
    why: 'a label set is replaced whole, so only the last set survives',
  },
  {
    methods: ['POST'],
    pattern: /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/labels$/,
    class: OP_CLASS.SQUASHABLE,
    key: (m) => `labeladd:${m[1]}/${m[2]}#${m[3]}`,
    why: 'adding labels is additive, so N adds are one call with the union',
  },
  {
    methods: ['DELETE'],
    pattern: /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/labels\/([^/]+)$/,
    class: OP_CLASS.COALESCIBLE,
    key: (m) => `label:${m[1]}/${m[2]}#${m[3]}:${m[4]}`,
    why: 'removing one label twice removes it once',
  },
  {
    methods: ['PATCH'],
    pattern: /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)$/,
    class: OP_CLASS.COALESCIBLE,
    key: (m) => `issue:${m[1]}/${m[2]}#${m[3]}`,
    why: 'an issue edit is last-write-wins on the fields it sets',
  },
  {
    methods: ['PUT', 'DELETE'],
    pattern: /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/,
    class: OP_CLASS.COALESCIBLE,
    key: (m, query) => `file:${m[1]}/${m[2]}:${query.ref ?? 'HEAD'}:${m[3]}`,
    why: 'a file write is last-write-wins per ref; a delete then a write is the write',
  },
  {
    methods: ['PUT', 'DELETE'],
    pattern: /^\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/lock$/,
    class: OP_CLASS.COALESCIBLE,
    key: (m) => `lock:${m[1]}/${m[2]}#${m[3]}`,
    why: 'locking is a flag, and the last caller wins',
  },
  {
    methods: ['PATCH'],
    pattern: /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)$/,
    class: OP_CLASS.COALESCIBLE,
    key: (m) => `pull:${m[1]}/${m[2]}#${m[3]}`,
    why: 'a pull request edit is last-write-wins on the fields it sets',
  },
]);

// Operations that must each happen. Named rather than inferred, because a
// pattern that misses one of these turns a comment into a no-op.
const SERIAL_PATTERNS = Object.freeze([
  /^\/repos\/[^/]+\/[^/]+\/issues$/,
  /^\/repos\/[^/]+\/[^/]+\/issues\/\d+\/comments$/,
  /^\/repos\/[^/]+\/[^/]+\/pulls$/,
  /^\/repos\/[^/]+\/[^/]+\/pulls\/\d+\/reviews$/,
  /^\/repos\/[^/]+\/[^/]+\/pulls\/\d+\/comments$/,
  /\/merge$/,
  /\/actions\/workflows\/[^/]+\/dispatches$/,
  /\/check-runs$/,
  /\/check-suites$/,
  /\/statuses\/[^/]+$/,
  /^\/repos\/[^/]+\/[^/]+\/deployments$/,
  /^\/repos\/[^/]+\/[^/]+\/releases$/,
  /^\/repos\/[^/]+\/[^/]+\/git\/refs(\/|$)/,
  /^\/repos\/[^/]+\/[^/]+\/git\/tags$/,
]);

const READS = Object.freeze(['GET', 'HEAD']);

/**
 * Classify one GitHub REST operation, and name the key its class acts on.
 *
 * @param {{method?: string, path?: string}} operation
 * @returns {{class: string, why: string, key: string|null}}
 */
export function classifyOperation({ method = 'GET', path = '/' } = {}) {
  if (typeof method !== 'string' || typeof path !== 'string') {
    refuse('bad_event', 'classifyOperation needs a string method and path');
  }
  const verb = method.toUpperCase();
  const [route, search = ''] = path.split('?');
  const query = Object.fromEntries(new URLSearchParams(search));

  if (READS.includes(verb)) {
    return { class: OP_CLASS.READ, why: 'a read, and a 304 costs no quota', key: null };
  }
  if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(verb)) {
    refuse('bad_event', `${verb} is not a GitHub REST write`);
  }

  for (const rule of RULES) {
    if (!rule.methods.includes(verb)) continue;
    const match = rule.pattern.exec(route);
    if (match) {
      return { class: rule.class, why: rule.why, key: rule.key(match, query) };
    }
  }
  for (const pattern of SERIAL_PATTERNS) {
    if (pattern.test(route)) {
      return { class: OP_CLASS.SERIAL, why: 'every call is an artifact', key: null };
    }
  }
  return { class: OP_CLASS.SERIAL, why: 'unrecognised write, so it is never dropped', key: null };
}

/**
 * The forge's own backoff, in seconds, or null when the response is not a
 * throttle.
 *
 * GitHub answers a secondary limit with 403 or 429 and a `retry-after`, and a
 * primary limit with 403 and `x-ratelimit-remaining: 0` plus a reset epoch.
 * Both are deferrals rather than failures, which is why this returns a number
 * the caller can put on the event instead of an error it has to invent a wait
 * for. `Retry-After` wins over the local interval in `pipe-mutative-pace`.
 *
 * @param {{status?: number, headers?: object}} response
 * @param {number} now Seconds since the epoch, injectable for tests.
 * @returns {number|null}
 */
export function retryAfterOf(response = {}, now = Math.floor(Date.now() / 1000)) {
  const status = Number(response.status);
  if (status !== 403 && status !== 429) return null;
  const headers = response.headers && typeof response.headers === 'object' ? response.headers : {};
  const lower = {};
  for (const [name, value] of Object.entries(headers)) lower[String(name).toLowerCase()] = value;
  const pick = (name) => {
    const value = lower[name];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
  };

  const direct = pick('retry-after');
  if (direct !== null && /^\d+$/.test(direct.trim())) {
    return Math.max(1, Number(direct.trim()));
  }
  const remaining = pick('x-ratelimit-remaining');
  const reset = pick('x-ratelimit-reset');
  if (remaining === '0' && reset !== null && /^\d+$/.test(reset.trim())) {
    return Math.max(1, Number(reset.trim()) - Number(now));
  }
  return null;
}

