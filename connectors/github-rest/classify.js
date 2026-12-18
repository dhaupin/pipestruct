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
const RULES = Object.freeze([
  {
    methods: ['PUT'],
    pattern: /^\/repos\/[^/]+\/[^/]+\/issues\/\d+\/labels$/,
    class: OP_CLASS.SQUASHABLE,
    why: 'a label set is replaced whole, so N adds are one call',
  },
  {
    methods: ['POST', 'DELETE'],
    pattern: /\/issues\/\d+\/labels(\/|$)/,
    class: OP_CLASS.COALESCIBLE,
    why: 'adding or removing a label is last-write-wins on that label',
  },
  {
    methods: ['PATCH'],
    pattern: /^\/repos\/[^/]+\/[^/]+\/issues\/\d+$/,
    class: OP_CLASS.COALESCIBLE,
    why: 'an issue edit is last-write-wins on the fields it sets',
  },
  {
    methods: ['PUT', 'DELETE'],
    pattern: /^\/repos\/[^/]+\/[^/]+\/contents\//,
    class: OP_CLASS.COALESCIBLE,
    why: 'a file write is last-write-wins; a delete then a write is the write',
  },
  {
    methods: ['PUT', 'DELETE'],
    pattern: /\/issues\/\d+\/lock$/,
    class: OP_CLASS.COALESCIBLE,
    why: 'locking is a flag, and the last caller wins',
  },
  {
    methods: ['PATCH'],
    pattern: /^\/repos\/[^/]+\/[^/]+\/pulls\/\d+$/,
    class: OP_CLASS.COALESCIBLE,
    why: 'a pull request edit is last-write-wins on the fields it sets',
  },
]);

// Operations that must each happen. Named rather than inferred, because a
// pattern that misses one of these turns a comment into a no-op.
const SERIAL_PATTERNS = Object.freeze([
  /^\/repos\/[^/]+\/[^/]+\/issues$/,
  /^\/repos\/[^/]+\/[^/]+\/issues\/\d+\/comments$/,
  /^\/repos\/[^/]+\/[^/]+\/pulls$/,
  /\/merge$/,
  /\/actions\/workflows\/[^/]+\/dispatches$/,
  /^\/repos\/[^/]+\/[^/]+\/releases$/,
  /\/git\/refs(\/|$)/,
]);

const READS = Object.freeze(['GET', 'HEAD']);

/**
 * Classify one GitHub REST operation.
 *
 * @param {{method?: string, path?: string}} operation
 * @returns {{class: string, why: string}}
 */
export function classifyOperation({ method = 'GET', path = '/' } = {}) {
  if (typeof method !== 'string' || typeof path !== 'string') {
    refuse('bad_event', 'classifyOperation needs a string method and path');
  }
  const verb = method.toUpperCase();
  const route = path.split('?')[0];

  if (READS.includes(verb)) {
    return { class: OP_CLASS.READ, why: 'a read, and a 304 costs no quota' };
  }
  if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(verb)) {
    refuse('bad_event', `${verb} is not a GitHub REST write`);
  }

  for (const rule of RULES) {
    if (rule.methods.includes(verb) && rule.pattern.test(route)) {
      return { class: rule.class, why: rule.why };
    }
  }
  for (const pattern of SERIAL_PATTERNS) {
    if (pattern.test(route)) {
      return { class: OP_CLASS.SERIAL, why: 'every call is an artifact' };
    }
  }
  return { class: OP_CLASS.SERIAL, why: 'unrecognised write, so it is never dropped' };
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

