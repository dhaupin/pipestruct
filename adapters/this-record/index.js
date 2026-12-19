import { OP_CLASS } from '../../src/contract.mjs';
import { TIER } from '../../src/tiers.mjs';
import { refuse } from '../../src/refusals.mjs';

const STATES = Object.freeze({
  public: TIER.PUBLIC,
  private: TIER.PRIVATE,
  local: TIER.LOCAL,
  staging: TIER.STAGING,
});

// Only a value kind may be merged. The allowlist is explicit so an
// unclassified kind falls to serial, which is the conservative default.
const VALUE_KINDS = Object.freeze(new Set(['brain', 'origin', 'recipe']));

export default {
  id: 'this-record',
  title: '.this record to pipe event',
  from: 'this/record',
  to: 'pipestruct/event',

  adapt(record, { state, namespace }) {
    const tier = STATES[state];
    if (!tier) refuse('unknown_tier', String(state));
    if (!record || typeof record.id !== 'string') refuse('bad_this_tree', 'a record needs an id');

    return {
      id: record.id,
      key: `${namespace}/${record.kind}/${record.subject}`,
      class: VALUE_KINDS.has(record.kind) ? OP_CLASS.SQUASHABLE : OP_CLASS.SERIAL,
      seq: record.seq ?? 0,
      payload: { state, tier, record },
    };
  },
};
