import { OP_CLASS } from './contract.mjs';
import { refuse } from './refusals.mjs';

// The four levers are pure. No clock, no sockets, no state of their own, so
// every property can be tested against a fixed list of events.

export function createBudget(limit) {
  if (!Number.isInteger(limit) || limit < 0) {
    refuse('bad_event', `budget limit must be a non-negative integer, got ${limit}`);
  }
  let spent = 0;
  return {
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
      if (!Number.isInteger(n) || n < 1) refuse('bad_spend', `a spend is a positive whole number of calls, got ${n}`);
      if (spent + n > limit) return false;
      spent += n;
      return true;
    },
  };
}

// Last write wins per key. The final state for a key survives; the earlier
// ones are superseded and named, never silently discarded.
export function coalesce(events) {
  const order = [];
  const latest = new Map();
  const superseded = [];

  for (const event of events) {
    if (event.class !== OP_CLASS.COALESCIBLE) {
      refuse('bad_event', `${event.id} is ${event.class}, not coalescible`);
    }
    if (latest.has(event.key)) superseded.push(latest.get(event.key).id);
    else order.push(event.key);
    latest.set(event.key, event);
  }

  return { merged: order.map((key) => latest.get(key)), superseded };
}

// N operations become one with an identical effect. Only squashable
// operations may enter; a serial operation is a refusal, not a merge.
export function squash(events, { id } = {}) {
  const merged = [];
  const absorbed = [];

  for (const event of events) {
    if (event.class === OP_CLASS.SERIAL) refuse('squash_refused', event.id);
    if (event.class !== OP_CLASS.SQUASHABLE) {
      refuse('bad_event', `${event.id} is ${event.class}, not squashable`);
    }
    absorbed.push(event.id);
  }

  if (events.length === 0) return { merged, absorbed };

  const last = events[events.length - 1];
  merged.push({
    id: id ?? `squash:${last.key ?? last.id}`,
    key: last.key ?? null,
    class: OP_CLASS.SQUASHABLE,
    op: last.op,
    payload: events.flatMap((event) => event.payload ?? []),
    squashedFrom: absorbed,
  });

  return { merged, absorbed };
}

// Space events by an interval. Returns new events carrying an `at` field so
// the schedule is inspectable rather than implied by a sleep.
export function pace(events, { intervalMs = 1000, startAt = 0 } = {}) {
  return events.map((event, index) => ({
    ...event,
    at: startAt + index * intervalMs,
  }));
}

// A deferral without a maximum age is a black hole. Every deferred event
// carries one, and an event that ages out is a finding, not a deletion.
export function deferEvent(event, { at = 0, maxAgeMs }) {
  if (!Number.isInteger(maxAgeMs) || maxAgeMs <= 0) {
    refuse('no_max_age', `${event.id} was deferred with maxAgeMs=${maxAgeMs}`);
  }
  return { ...event, deferredAt: at, expiresAt: at + maxAgeMs };
}

export function expire(queue, at) {
  const live = [];
  const agedOut = [];
  for (const event of queue) {
    if (at >= event.expiresAt) agedOut.push(event);
    else live.push(event);
  }
  return { live, agedOut };
}

// Per key, the forwarded order must match the arrival order. A force push is
// never coalesced across, because a non-fast-forward means an intermediate
// commit may be pinned by an open pull request.
export function orderPerKey(events) {
  const lastByKey = new Map();
  for (const event of events) {
    const key = event.key ?? event.id;
    const previous = lastByKey.get(key);
    if (previous !== undefined && event.seq < previous) {
      return { ok: false, key, seq: event.seq, previous };
    }
    lastByKey.set(key, event.seq);
  }
  return { ok: true };
}
