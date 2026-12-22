import { assertService } from '../../src/layers.mjs';
import { assertOptions, refuse, show } from '../../src/refusals.mjs';

// The pace lever is pure: no clock, no memory. A bucket that refills needs
// both, so it lives here, is started once, and is stopped when the instance
// is revoked. `now` is injected so a test can move time without sleeping.
export function createTokenBucket(options = {}) {
  const { capacity = 10, refillPerSecond = 1, now = () => Date.now() } = assertOptions(options, 'createTokenBucket');
  // A bucket is a ceiling. A capacity that is not a whole number and a refill
  // that is not a number leave it either always empty or never refilling, and
  // both of those are a pace the operator did not ask for. Zero is a real
  // answer: a bucket that starts closed and opens as it refills.
  if (!Number.isInteger(capacity) || capacity < 0) {
    refuse('bad_event', `a bucket capacity is a non-negative whole number of calls, got ${show(capacity)}`);
  }
  if (typeof refillPerSecond !== 'number' || !Number.isFinite(refillPerSecond) || refillPerSecond < 0) {
    refuse('bad_event', `a refill rate is a number of calls per second, got ${show(refillPerSecond)}`);
  }
  if (typeof now !== 'function') refuse('bad_event', 'a bucket needs a clock function');

  let tokens = capacity;
  let last = now();
  let timer = null;

  const refill = () => {
    const at = now();
    const gained = ((at - last) / 1000) * refillPerSecond;
    if (gained > 0) {
      tokens = Math.min(capacity, tokens + gained);
      last = at;
    }
  };

  const service = {
    id: 'token-bucket',
    tier: 'private',
    capacity,

    start() {
      if (timer) return service;
      timer = setInterval(refill, 1000);
      timer.unref?.();
      return service;
    },

    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      return service;
    },

    get running() {
      return timer !== null;
    },

    get tokens() {
      refill();
      return tokens;
    },

    take(n = 1) {
      // A take is an increment, the same rule the budget keeps: a negative
      // count mints tokens above the ceiling, so one call buys a burst, and a
      // burst is what the bucket exists to prevent.
      if (!Number.isInteger(n) || n < 1) refuse('bad_spend', `a take is a positive whole number of calls, got ${show(n)}`);
      refill();
      if (tokens >= n) {
        tokens -= n;
        return true;
      }
      return false;
    },
  };

  return assertService({ id: 'token-bucket', service });
}
