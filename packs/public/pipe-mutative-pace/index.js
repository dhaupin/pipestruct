import { ACTION, OP_CLASS, VERDICT, decision } from '../../../src/contract.mjs';
import { refuse } from '../../../src/refusals.mjs';

const INTERVAL_MS = 1000;
// The forge's Retry-After is honoured, but not without a ceiling: a header of
// `retry-after: 999999999` is a number a transport would sleep on for decades,
// and no forge issues one on purpose. An hour is the longest wait a primary or
// secondary limit actually needs.
const MAX_WAIT_MS = 60 * 60 * 1000;

// Serial operations. Every one must happen, in order, so this pipe paces and
// never merges. Retry-After from the forge wins over the local interval.
export default {
  id: 'pipe-mutative-pace',
  title: 'mutative pace',
  properties: [3, 4, 5],

  appliesTo(event) {
    return event.class === OP_CLASS.SERIAL;
  },

  decide({ event, at = 0 }) {
    if (event.class !== OP_CLASS.SERIAL) {
      refuse('bad_event', `${event.id} is ${event.class}, not serial`);
    }

    const retryAfter = Number(event.payload?.retryAfter);
    const asked = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : INTERVAL_MS;
    const wait = Math.min(asked, MAX_WAIT_MS);
    const clamped = wait < asked;

    return decision({
      verdict: VERDICT.HELD,
      action: ACTION.FORWARD,
      reason: `serialized, next slot at ${at + wait}ms${clamped ? ` (retry-after ${asked}ms clamped to ${MAX_WAIT_MS}ms)` : ''}`,
      key: event.key,
      extra: { intervalMs: wait, retryAfter: Number.isFinite(retryAfter) ? retryAfter : null, clamped },
    });
  },
};
