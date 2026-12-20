import { ACTION, OP_CLASS, VERDICT, decision } from '../../../src/contract.mjs';
import { refuse } from '../../../src/refusals.mjs';

// Coalescible writes. Everything merges except a force push, which forwards
// alone: a non-fast-forward means an intermediate commit may be pinned by an
// open pull request, so it is never coalesced across.
export default {
  id: 'pipe-write-coalesce',
  title: 'write coalesce',
  properties: [1, 2, 5],

  appliesTo(event) {
    return event.class === OP_CLASS.COALESCIBLE;
  },

  decide({ event }) {
    if (event.class !== OP_CLASS.COALESCIBLE) {
      refuse('bad_event', `${event.id} is ${event.class}, not coalescible`);
    }

    // `force` decides whether this write may be merged with another, so a value
    // that is neither true nor false cannot be read as false: `force: "true"` is
    // a force push by any other name, and coalescing it across is the one thing
    // this pipe promises never to do.
    const force = event.payload?.force;
    if (force !== undefined && typeof force !== 'boolean') {
      refuse('bad_event', `${event.id} carries a non-boolean force, which cannot be read as "merge"`);
    }

    if (force === true) {
      return decision({
        verdict: VERDICT.HELD,
        action: ACTION.FORWARD,
        reason: 'force push, exempt from coalescing',
        key: event.key,
      });
    }

    return decision({
      verdict: VERDICT.SHAPED,
      action: ACTION.MERGE,
      reason: 'queued for last write wins on the key',
      key: event.key,
      extra: { mergeMode: 'coalesce' },
    });
  },
};
