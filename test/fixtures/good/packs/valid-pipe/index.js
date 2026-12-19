import { ACTION, OP_CLASS, VERDICT, decision } from '../../../../../src/contract.mjs';

export default {
  id: 'valid-pipe',
  title: 'fixture',
  properties: [1],
  decide({ event }) {
    return decision({
      verdict: VERDICT.HELD,
      action: ACTION.FORWARD,
      reason: 'fixture forwards everything',
      key: event.key,
    });
  },
};
