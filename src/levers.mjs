import { OP_CLASS } from './contract.mjs';
import { copyFrozen } from './copy.mjs';
import { subjectKey } from './budget.mjs';
import { assertOptions, refuse, show } from './refusals.mjs';

// The levers are pure in the sense that matters: no clock, no sockets, and no
// module state. The budget and the in-flight cap hold the counter they are, so
// every property can still be tested against a fixed list of events.

const assertEvents = (events, label) => {
  if (!Array.isArray(events)) refuse('bad_event', `${label} takes a list of events`);
  for (const event of events) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) {
      refuse('bad_event', `${label} takes events, not ${event === null ? 'null' : typeof event}`);
    }
  }
  return events;
};

export function createBudget(limit) {
  if (!Number.isInteger(limit) || limit < 0) {
    refuse('bad_event', `budget limit must be a non-negative integer, got ${show(limit)}`);
  }
  let spent = 0;
  return Object.freeze({
    limit,
    get spent() {
      return spent;
    },
    get remaining() {
      return limit - spent;
    },
    get exhausted() {
      return spent >= limit;
    },
    spend(n = 1) {
      // A spend only ever moves the counter up. A negative or fractional count
      // is not a spend, it is a refund or a guess, and the budget is handed to
      // every pack, so this is a door an extension can knock on.
      if (!Number.isInteger(n) || n < 1) refuse('bad_spend', `a spend is a positive whole number of calls, got ${show(n)}`);
      if (spent + n > limit) return false;
      spent += n;
      return true;
    },
  });
}

// A rate limit is a count per window; a forge's secondary limit is also a count
// of calls open at once. A bucket cannot see that, because two calls that
// started together have spent the same two units whether they are still open or
// already answered. So the cap is its own counter, keyed by subject, and a call
// that finds the row full is deferred rather than dropped.
export function createInFlight(options = {}) {
  const { limit, waitMs = 1000, maxSubjects = 64 } = assertOptions(options, 'createInFlight');
  if (!Number.isInteger(limit) || limit < 1) {
    refuse('bad_event', `an in-flight limit is a positive integer, got ${show(limit)}`);
  }
  if (!Number.isInteger(waitMs) || waitMs < 1) {
    refuse('bad_event', `an in-flight wait is a positive integer of milliseconds, got ${show(waitMs)}`);
  }
  if (!Number.isInteger(maxSubjects) || maxSubjects < 1) {
    refuse('bad_event', `an in-flight subject table holds at least one row, got ${show(maxSubjects)}`);
  }
  const counts = new Map();
  const keyOf = (subject) => {
    const key = subjectKey(subject);
    if (key === null) refuse('bad_event', 'an in-flight cap is per credential, so the subject needs a value');
    return key;
  };
  return Object.freeze({
    limit,
    maxSubjects,
    waitSeconds: Math.max(1, Math.ceil(waitMs / 1000)),
    get inFlight() {
      let total = 0;
      for (const count of counts.values()) total += count;
      return total;
    },
    inFlightFor(subject) {
      return counts.get(keyOf(subject)) ?? 0;
    },
    remaining(subject) {
      return limit - (counts.get(keyOf(subject)) ?? 0);
    },
    acquire(subject) {
      const key = keyOf(subject);
      let current = counts.get(key);
      if (current === undefined) {
        // A subject is caller-supplied, so an uncapped map keyed by one is a
        // memory leak with a concurrency costume. Past the cap the gate refuses
        // rather than evicting a row, because forgetting an open slot is how a
        // cap stops being a cap.
        if (counts.size >= maxSubjects) {
          refuse('budget_exhausted', `the in-flight table holds ${maxSubjects} rows; ${key} would grow it without bound`);
        }
        current = 0;
      }
      if (current >= limit) return false;
      counts.set(key, current + 1);
      return true;
    },
    release(subject) {
      const key = keyOf(subject);
      const current = counts.get(key) ?? 0;
      if (current === 0) refuse('bad_event', `release without an acquire for ${key}`);
      if (current === 1) counts.delete(key);
      else counts.set(key, current - 1);
      return true;
    },
  });
}

// Jitter spreads a herd that was deferred together, and it is derived from the
// call's own id rather than a clock or a random source, so a replay produces the
// same schedule. `ratio` is the fraction of the wait that may be added.
export function jitter(seconds, options = {}) {
  const { ratio = 0, seed = '' } = assertOptions(options, 'jitter');
  if (!Number.isFinite(seconds) || seconds < 1) {
    refuse('bad_event', `jitter needs a wait of at least one second, got ${show(seconds)}`);
  }
  if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) {
    refuse('bad_event', `a jitter ratio is between 0 and 1, got ${show(ratio)}`);
  }
  if (ratio === 0) return Math.ceil(seconds);
  let hash = 2166136261;
  for (const char of String(seed)) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  // FNV alone leaves the high bits of a short seed almost unchanged, which
  // clustered a set of one-character ids; the murmur finalizer is the avalanche.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
  hash ^= hash >>> 16;
  return Math.ceil(seconds * (1 + ((hash >>> 0) / 0x100000000) * ratio));
}

// Last write wins per key. The final state for a key survives; the earlier
// ones are superseded and named, never silently discarded.
export function coalesce(events) {
  assertEvents(events, 'coalesce');
  const order = [];
  const latest = new Map();
  const superseded = [];

  for (const rawEvent of events) {
    // The event is read once into a copy, so a stateful getter cannot pass the
    // class check and then name a different group below.
    const event = copyFrozen(rawEvent);
    if (event.class !== OP_CLASS.COALESCIBLE) {
      refuse('bad_event', `${show(event.id)} is ${show(event.class)}, not coalescible`);
    }
    // A write that names no key is its own group, named by its id. The harness
    // uses the same fallback, so this lever and the flush cannot disagree.
    const key = event.key ?? event.id;
    if (typeof key !== 'string' || key.length === 0) {
      refuse('bad_event', `${show(event.id)} has no merge key, so there is no group to coalesce`);
    }
    if (latest.has(key)) superseded.push(latest.get(key).id);
    else order.push(key);
    latest.set(key, event);
  }

  // The lever returns its own frozen copy of the winning event. A caller that
  // keeps the result and mutates its input must not rewrite the merge.
  return Object.freeze({
    merged: Object.freeze(order.map((key) => copyFrozen(latest.get(key)))),
    superseded: Object.freeze([...superseded]),
  });
}

// N operations become one with an identical effect. Only squashable
// operations may enter; a serial operation is a refusal, not a merge.
export function squash(events, options = {}) {
  assertEvents(events, 'squash');
  const { id } = assertOptions(options, 'squash');
  if (id !== undefined && id !== null && (typeof id !== 'string' || id.length === 0)) {
    refuse('bad_usage', `a squash id is a non-empty string, got ${show(id)}`);
  }
  const merged = [];
  const absorbed = [];
  // A squash names the merged event by the last input, so the inputs are read
  // once into copies. A stateful getter could otherwise answer one class to the
  // check and another to the comparison below.
  const inputs = events.map((event) => copyFrozen(event));

  for (const event of inputs) {
    if (event.class === OP_CLASS.SERIAL) refuse('squash_refused', event.id);
    if (event.class !== OP_CLASS.SQUASHABLE) {
      refuse('bad_event', `${show(event.id)} is ${show(event.class)}, not squashable`);
    }
    absorbed.push(event.id);
  }

  if (inputs.length === 0) return Object.freeze({ merged: Object.freeze(merged), absorbed: Object.freeze(absorbed) });

  const last = inputs[inputs.length - 1];
  const name = last.key ?? last.id;
  // The merged event is evidence, so it crosses the same copy the other levers
  // use. Freezing only the outer array left `merged[0]` writable, and a shallow
  // op copy left its nested fields shared with an input the caller still owns.
  merged.push(copyFrozen({
    id: id ?? `squash:${typeof name === 'string' ? name : show(name)}`,
    key: last.key ?? null,
    class: OP_CLASS.SQUASHABLE,
    op: last.op && typeof last.op === 'object' && !Array.isArray(last.op)
      ? last.op
      : last.op,
    payload: inputs.flatMap((event) => event.payload ?? []),
    squashedFrom: [...absorbed],
  }));

  return Object.freeze({ merged: Object.freeze(merged), absorbed: Object.freeze([...absorbed]) });
}

// Space events by an interval. Returns new events carrying an `at` field so
// the schedule is inspectable rather than implied by a sleep.
export function pace(events, options = {}) {
  assertEvents(events, 'pace');
  const { intervalMs = 1000, startAt = 0 } = assertOptions(options, 'pace');
  if (!Number.isInteger(intervalMs) || intervalMs < 0) refuse('bad_event', 'a pace interval is a non-negative whole number of milliseconds');
  if (!Number.isInteger(startAt)) refuse('bad_event', 'a pace start is a whole number of milliseconds');
  return Object.freeze(events.map((event, index) => copyFrozen({
    ...copyFrozen(event),
    at: startAt + index * intervalMs,
  })));
}

// A deferral without a maximum age is a black hole. Every deferred event
// carries one, and an event that ages out is a finding, not a deletion.
export function deferEvent(event, options = {}) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) refuse('bad_event', 'a deferral names an event');
  let own;
  try {
    own = copyFrozen(event);
  } catch (error) {
    refuse('bad_event', 'a deferral event could not be copied');
  }
  const { at = 0, maxAgeMs } = assertOptions(options, 'deferEvent');
  if (!Number.isInteger(at)) refuse('bad_event', 'a deferral clock is a whole number');
  if (!Number.isInteger(maxAgeMs) || maxAgeMs <= 0) {
    refuse('no_max_age', `${show(own.id)} was deferred with maxAgeMs=${show(maxAgeMs)}`);
  }
  return copyFrozen({ ...own, deferredAt: at, expiresAt: at + maxAgeMs });
}

export function expire(queue, at) {
  assertEvents(queue, 'expire');
  if (!Number.isInteger(at)) refuse('bad_event', 'an expiry clock is a whole number');
  const live = [];
  const agedOut = [];
  for (const rawEvent of queue) {
    // A deferral without a deadline is the black hole `deferEvent` refuses to
    // create. Reading `at >= undefined` kept it live forever instead of saying
    // the queue was not a deferral queue. The event and its deadline are read
    // once, so a stateful getter cannot pass the shape check and then answer a
    // different number to the comparison.
    const event = copyFrozen(rawEvent);
    let expiresAt;
    try {
      expiresAt = event.expiresAt;
    } catch (error) {
      refuse('bad_event', `${show(event.id)} has an expiresAt that cannot be read`);
    }
    if (!Number.isInteger(expiresAt)) {
      refuse('bad_event', `${show(event.id)} has no expiresAt, so it would never age out`);
    }
    if (at >= expiresAt) agedOut.push(event);
    else live.push(event);
  }
  // The caller may keep the queue, so an expiry returns its own frozen copies
  // of the events that stayed and the events that aged out. Returning the
  // input references let a queue entry be rewritten through the result.
  return Object.freeze({
    live: Object.freeze(live.map((event) => copyFrozen(event))),
    agedOut: Object.freeze(agedOut.map((event) => copyFrozen(event))),
  });
}

// Per key, the forwarded order must match the arrival order. A force push is
// never coalesced across, because a non-fast-forward means an intermediate
// commit may be pinned by an open pull request.
export function orderPerKey(events) {
  assertEvents(events, 'orderPerKey');
  const lastByKey = new Map();
  for (const rawEvent of events) {
    // A missing sequence made `undefined < undefined` false, so a queue that
    // carried no order at all was reported as ordered. A sequence is the fact
    // the check is about, and a non-integer one is refused rather than guessed.
    // The event is copied once, so a getter cannot answer one sequence and a
    // different key.
    const event = copyFrozen(rawEvent);
    let seq;
    try {
      seq = event.seq;
    } catch (error) {
      refuse('bad_event', `${show(event.id)} has a seq that cannot be read`);
    }
    if (!Number.isInteger(seq)) {
      refuse('bad_event', `${show(event.id)} has no seq, so its order cannot be checked`);
    }
    const key = event.key ?? event.id;
    if (typeof key !== 'string' || key.length === 0) {
      refuse('bad_event', `${show(event.id)} has no key, so its order cannot be grouped`);
    }
    const previous = lastByKey.get(key);
    if (previous !== undefined && seq < previous) {
      return { ok: false, key, seq, previous };
    }
    lastByKey.set(key, seq);
  }
  return { ok: true };
}
