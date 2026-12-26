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

  const readNow = () => {
    let value;
    try {
      value = now();
    } catch (error) {
      refuse('bad_event', `a bucket clock could not be read: ${error?.message ?? String(error)}`);
    }
    if (!Number.isFinite(value)) {
      refuse('bad_event', `a bucket clock is a finite number, got ${show(value)}`);
    }
    return value;
  };

  let tokens = capacity;
  let last = readNow();
  let timer = null;

  const refill = () => {
    const at = readNow();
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
      // A background tick cannot throw into node's timer loop. If the clock
      // fails the bucket stops rather than taking the process down, and the
      // last token count stays honest.
      timer = setInterval(() => {
        try {
          refill();
        } catch {
          clearInterval(timer);
          timer = null;
        }
      }, 1000);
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
    // A token returned for a call that did not happen is not a refund of a
    // spent call; it is the bucket forgetting a reservation. The ceiling still
    // holds, because a bucket that can grow past capacity is not a bucket.
    release(n = 1) {
      if (!Number.isInteger(n) || n < 1) {
        refuse('bad_spend', `a release is a positive whole number of calls, got ${show(n)}`);
      }
      refill();
      tokens = Math.min(capacity, tokens + n);
      return true;
    },
  };

  return assertService({ id: 'token-bucket', service });
}
