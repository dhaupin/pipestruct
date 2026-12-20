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

    // The etag is stored and later echoed into a request as `If-None-Match`, so
    // it is checked here: a value carrying CR or LF would split that request the
    // same way a header value splits a response, and the state would replay it
    // for every later read of this key.
    const offered = event.payload?.etag;
    if (offered !== undefined && offered !== null) {
      if (typeof offered !== 'string') {
        refuse('bad_event', `${event.id} carries a non-string etag`);
      }
      if (/[\u0000-\u001f\u007f]/.test(offered)) {
        refuse('bad_event', `${event.id} carries a control character in its etag`);
      }
      if (offered.length > 0) state.set(event.key, offered);
    }

    return decision({
      verdict: VERDICT.HELD,
      action: ACTION.FORWARD,
      reason: 'no cached validator, plain read',
      key: event.key,
    });
  },
};
