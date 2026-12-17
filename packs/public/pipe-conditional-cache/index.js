import { ACTION, OP_CLASS, VERDICT, decision } from '../../../src/contract.mjs';
import { refuse } from '../../../src/refusals.mjs';

// Reads only. The pipe forwards an authenticated conditional request, and a
// 304 is reported SHAPED rather than HELD, because the answer came from the
// cache and the receipt has to say so.
export default {
  id: 'pipe-conditional-cache',
  title: 'conditional cache',
  properties: [1, 3],

  appliesTo(event) {
    return event.class === OP_CLASS.READ;
  },

  decide({ event, state }) {
    if (event.class !== OP_CLASS.READ) {
      refuse('bad_event', `${event.id} is ${event.class}, not a read`);
    }

    const etag = state.get(event.key);
    if (etag) {
      return decision({
        verdict: VERDICT.SHAPED,
        action: ACTION.FORWARD,
        reason: `conditional request carries If-None-Match ${etag}`,
        key: event.key,
        extra: { conditional: true, etag },
      });
    }

    if (event.payload?.etag) state.set(event.key, event.payload.etag);

    return decision({
      verdict: VERDICT.HELD,
      action: ACTION.FORWARD,
      reason: 'no cached validator, plain read',
      key: event.key,
    });
  },
};
