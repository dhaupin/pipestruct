import { subjectKey } from './budget.mjs';
import { assertOptions, refuse } from './refusals.mjs';

// A conditional request answered 304 costs nothing at the forge, so the body a
// reader already has is worth keeping. The cache stores an entry only when the
// response carried an etag, because an entry without one cannot be revalidated
// and serving it would be guessing. Two reads of the same subject, method and
// path are the same read: the subject is in the key because a private body is
// not another tenant's.
export function createResponseCache(options = {}) {
  const { maxEntries = 256, now = () => Date.now() } = assertOptions(options, 'createResponseCache');
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    refuse('bad_event', `a response cache holds at least one entry, got ${maxEntries}`);
  }
  if (typeof now !== 'function') refuse('bad_event', 'a response cache needs a clock function');

  const entries = new Map();
  const flights = new Map();

  const keyOf = ({ subject, method, path }) => JSON.stringify([
    subjectKey(subject),
    String(method ?? '').toUpperCase(),
    String(path ?? ''),
  ]);

  return Object.freeze({
    maxEntries,
    get size() {
      return entries.size;
    },
    key: keyOf,
    get(key) {
      return entries.get(key) ?? null;
    },
    set(key, { etag, body = null, status = 200 }) {
      if (typeof etag !== 'string' || etag.length === 0) {
        entries.delete(key);
        return null;
      }
      if (!entries.has(key) && entries.size >= maxEntries) {
        // The oldest entry goes, because a cache is not a budget: forgetting a
        // cached body costs a call, and forgetting a spend costs a limit.
        const oldest = [...entries.entries()].sort((a, b) => a[1].storedAt - b[1].storedAt)[0];
        if (oldest) entries.delete(oldest[0]);
      }
      const entry = Object.freeze({ etag, body, status, storedAt: now() });
      entries.set(key, entry);
      return entry;
    },
    delete(key) {
      return entries.delete(key);
    },
    clear() {
      entries.clear();
      flights.clear();
    },
    // Single-flight: one loader per key, shared by every caller while it runs.
    // A burst of identical reads is one call, which is the point of the cache
    // when the answer is already in flight. The loader is handed the entry the
    // key held when the flight started, so the caller can build a conditional
    // request from the same etag even if the entry is evicted meanwhile.
    async run(key, loader) {
      if (flights.has(key)) return flights.get(key);
      const flight = (async () => loader(entries.get(key) ?? null))();
      flights.set(key, flight);
      try {
        return await flight;
      } finally {
        if (flights.get(key) === flight) flights.delete(key);
      }
    },
  });
}
