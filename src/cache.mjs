import { subjectKey } from './budget.mjs';
import { copyFrozen } from './copy.mjs';
import { assertOptions, errorText, isRefusal, refuse, show, UNSENDABLE } from './refusals.mjs';

// A conditional request answered 304 costs nothing at the forge, so the body a
// reader already has is worth keeping. The cache stores an entry only when the
// response carried an etag, because an entry without one cannot be revalidated
// and serving it would be guessing. Two reads of the same subject, method and
// path are the same read: the subject is in the key because a private body is
// not another tenant's.
export function createResponseCache(options = {}) {
  const { maxEntries = 256, now = () => Date.now() } = assertOptions(options, 'createResponseCache');
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    refuse('bad_event', `a response cache holds at least one entry, got ${show(maxEntries)}`);
  }
  if (typeof now !== 'function') refuse('bad_event', 'a response cache needs a clock function');

  const entries = new Map();
  const flights = new Map();

  const keyOf = (declaration) => {
    if (!declaration || typeof declaration !== 'object' || Array.isArray(declaration)) {
      refuse('bad_event', 'a cache key is declared from a subject, a method and a path');
    }
    let own;
    try {
      own = { ...declaration };
    } catch (error) {
      refuse('bad_event', `a cache key could not be read: ${errorText(error)}`);
    }
    const { subject, method, path } = own;
    if (method !== undefined && method !== null && typeof method !== 'string') {
      refuse('bad_event', `a cache method is a string, got ${show(method)}`);
    }
    if (path !== undefined && path !== null && typeof path !== 'string') {
      refuse('bad_event', `a cache path is a string, got ${show(path)}`);
    }
    // A null subject is not one row with no name, it is every tenant at once:
    // the key would match the next caller that also omitted a value. The gate
    // already refuses that at its own door; this is the door the cache opens.
    let subjectPart;
    try {
      subjectPart = subjectKey(subject);
    } catch (error) {
      if (isRefusal(error)) throw error;
      refuse('bad_event', `a cache subject could not be read: ${errorText(error)}`);
    }
    if (subjectPart === null) {
      refuse('bad_event', 'a cache key needs the subject value: pass the credential or channel the read belongs to');
    }
    return JSON.stringify([
      subjectPart,
      String(method ?? '').toUpperCase(),
      String(path ?? ''),
    ]);
  };
  const assertKey = (key) => {
    if (typeof key !== 'string' || key.length === 0) refuse('bad_event', 'a cache key is a non-empty string');
  };

  return Object.freeze({
    maxEntries,
    get size() {
      return entries.size;
    },
    key: keyOf,
    get(key) {
      assertKey(key);
      return entries.get(key) ?? null;
    },
    set(key, entry) {
      assertKey(key);
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        refuse('bad_event', 'a cache entry is an object with an etag');
      }
      let own;
      try {
        own = { ...entry };
      } catch (error) {
        refuse('bad_event', `a cache entry could not be read: ${errorText(error)}`);
      }
      const { etag, body = null, status = 200 } = own;
      if (typeof etag !== 'string' || etag.length === 0) {
        entries.delete(key);
        return null;
      }
      if (UNSENDABLE.test(etag)) {
        refuse('bad_event', 'a cache etag carrying a control character cannot be sent as If-None-Match');
      }
      if (!Number.isInteger(status) || status < 100 || status > 599) {
        refuse('bad_event', `a cached response status is a whole number from 100 to 599, got ${show(status)}`);
      }
      let storedAt;
      try {
        storedAt = now();
      } catch (error) {
        refuse('bad_event', `a response cache clock could not be read: ${errorText(error)}`);
      }
      if (!Number.isFinite(storedAt)) {
        refuse('bad_event', `a response cache clock is a finite number, got ${show(storedAt)}`);
      }
      // The body is the value a 304 reuses, so it is copied when it is stored.
      // Holding the caller's object let a later mutation rewrite a cached answer
      // and the receipt that named it. The copy is made before the eviction,
      // because a body the copy refuses must not first evict a valid entry: a
      // failed store is a store that did nothing.
      const storedBody = copyFrozen(body);
      // Map insertion order is recency when a re-set moves its key to the end.
      // The oldest entry goes, because a cache is not a budget: forgetting a
      // cached body costs a call, and forgetting a spend costs a limit.
      if (entries.has(key)) entries.delete(key);
      if (entries.size >= maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      const stored = Object.freeze({ etag, body: storedBody, status, storedAt });
      entries.set(key, stored);
      return stored;
    },
    delete(key) {
      assertKey(key);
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
      assertKey(key);
      if (typeof loader !== 'function') refuse('bad_event', 'a cache flight needs a loader function');
      if (flights.has(key)) return flights.get(key);
      // The flight is registered before the loader can run. The async body used
      // to start synchronously, so a loader that asked for the same key again
      // saw no flight and recursed.
      // The entry is read now, not after the first await. A flight that looked
      // the key up when the loader finally ran could hand the loader null after
      // an eviction, while the caller had already built a conditional request
      // from the entry the flight was supposed to carry.
      const flightEntry = entries.get(key) ?? null;
      const flight = (async () => {
        await Promise.resolve();
        return loader(flightEntry);
      })();
      flights.set(key, flight);
      try {
        return await flight;
      } finally {
        if (flights.get(key) === flight) flights.delete(key);
      }
    },
  });
}
