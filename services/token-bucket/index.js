import { assertService } from '../../src/layers.mjs';

// The pace lever is pure: no clock, no memory. A bucket that refills needs
// both, so it lives here, is started once, and is stopped when the instance
// is revoked. `now` is injected so a test can move time without sleeping.
export function createTokenBucket({ capacity = 10, refillPerSecond = 1, now = () => Date.now() } = {}) {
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
