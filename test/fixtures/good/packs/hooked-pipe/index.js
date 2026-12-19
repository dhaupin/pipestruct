export function countVerdicts() {}

export default {
  id: 'hooked-pipe',
  title: 'a pack that carries a hook',
  properties: [1],
  appliesTo() {
    return true;
  },
  decide({ event }) {
    return { verdict: 'HELD', action: 'forward', reason: 'fixture', key: event.key ?? null };
  },
};
