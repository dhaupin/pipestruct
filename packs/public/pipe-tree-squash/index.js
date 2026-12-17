import { ACTION, OP_CLASS, VERDICT, decision } from '../../../src/contract.mjs';
import { refuse } from '../../../src/refusals.mjs';

// The semantic squash. Merging here is by meaning rather than by time, so
// only squashable operations may enter. A serial operation that reaches this
// pipe is a refusal, because two comments cannot become one without lying.
export default {
  id: 'pipe-tree-squash',
  title: 'tree squash',
  properties: [1, 2, 5],

  appliesTo(event) {
    return event.class === OP_CLASS.SQUASHABLE;
  },

  decide({ event }) {
    if (event.class === OP_CLASS.SERIAL) {
      refuse('squash_refused', event.id);
    }
    if (event.class !== OP_CLASS.SQUASHABLE) {
      refuse('bad_event', `${event.id} is ${event.class}, not squashable`);
    }

    return decision({
      verdict: VERDICT.SHAPED,
      action: ACTION.MERGE,
      reason: 'queued for one commit per tree',
      key: event.key,
      extra: { mergeMode: 'squash' },
    });
  },
};
