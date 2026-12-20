import { ACTION, assertDecision, decision } from './contract.mjs';
import { isRefusal, refuse } from './refusals.mjs';

// Mashing is composition, and composition is where a policy silently loosens.
// So a mash takes the strictest decision its members reached, never the last
// one and never the first: adding a pack to a mash can tighten it and can
// never relax it.
export const RESTRICTIVENESS = Object.freeze({
  [ACTION.FORWARD]: 0,
  [ACTION.DEGRADE]: 1,
  [ACTION.MERGE]: 2,
  [ACTION.DEFER]: 3,
  [ACTION.DROP]: 4,
});

export function mash(packs, { id } = {}) {
  if (!Array.isArray(packs) || packs.length === 0) refuse('bad_mash', 'a mash needs at least one pack');

  for (const pack of packs) {
    if (!pack || typeof pack.decide !== 'function') refuse('bad_mash', 'a member has no decide()');
    if (typeof pack.id !== 'string' || pack.id.length === 0) refuse('bad_mash', 'a member has no id');
  }

  const members = Object.freeze([...packs]);
  const name = id ?? `mash(${members.map((pack) => pack.id).join('+')})`;

  return {
    id: name,
    title: `a mash of ${members.length}`,
    // The members are carried, not hidden. The harness asserts each one
    // against the registry, so a mash cannot smuggle a pack the registry
    // never approved inside a pack it did.
    members,

    appliesTo(event) {
      return members.some((pack) => (pack.appliesTo ? pack.appliesTo(event) : true));
    },

    decide(context) {
      const { event } = context;
      const considered = [];
      let winner = null;

      for (const pack of members) {
        if (pack.appliesTo && !pack.appliesTo(event)) continue;
        // A member is a pack, so its decision crosses the same door. Without
        // this, an action the contract refuses is merely not the most
        // restrictive, and a missing reason is laundered into `${pack.id}: `.
        const decided = assertDecision(pack.decide(context));
        considered.push({ pack: pack.id, action: decided.action });
        if (!winner || RESTRICTIVENESS[decided.action] > RESTRICTIVENESS[winner.decided.action]) {
          winner = { pack, decided };
        }
      }

      if (!winner) {
        return decision({
          verdict: 'HELD',
          action: ACTION.FORWARD,
          reason: 'no member applies',
          key: event.key ?? null,
          extra: { mash: { considered } },
        });
      }

      return decision({
        ...winner.decided,
        reason: `${winner.pack.id}: ${winner.decided.reason}`.trim(),
        key: winner.decided.key ?? event.key ?? null,
        extra: { ...(winner.decided.extra ?? {}), mash: { decidedBy: winner.pack.id, considered } },
      });
    },

    // A mash's hooks are its members' hooks, run in order at each point. The
    // harness scopes the whole set to this mash's own runs, which is the same
    // scope each member would have had on its own.
    //
    // The loop answers to the same rule the harness applies to one pack's hook:
    // a return value is how a rewrite starts, so any value is refused, and a
    // failure that is not a refusal is `hook_failed`. Calling `fn(context)` and
    // dropping the result let a member return `{action: 'drop'}` and hear
    // nothing, which is the silence this rule exists to end.
    hooks: Object.freeze(
      Object.fromEntries(
        ['beforeDecide', 'afterDecide', 'afterForward', 'onRefusal']
          .map((point) => {
            const fns = members
              .filter((pack) => typeof pack.hooks?.[point] === 'function')
              .map((pack) => ({ id: pack.id, fn: pack.hooks[point] }));
            return [point, fns.length === 0 ? undefined : (context) => {
              for (const { id, fn } of fns) {
                let result;
                try {
                  result = fn(context);
                } catch (error) {
                  if (isRefusal(error)) throw error;
                  refuse('hook_failed', `${id} at ${point}: ${error?.message ?? error}`);
                }
                if (result !== undefined) refuse('hook_rewrite', `${id} at ${point} returned a value`);
              }
            }];
          })
          .filter(([, fn]) => fn),
      ),
    ),
  };
}
