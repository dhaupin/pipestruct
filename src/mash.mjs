import { ACTION, assertDecision, decision } from './contract.mjs';
import { callHook, packHooks } from './hooks.mjs';
import { errorText, isRefusal, refuse } from './refusals.mjs';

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

export function mash(packs, options = {}) {
  if (!Array.isArray(packs) || packs.length === 0) refuse('bad_mash', 'a mash needs at least one pack');
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    refuse('bad_mash', 'a mash takes an options object');
  }
  let own;
  try {
    own = { ...options };
  } catch (error) {
    refuse('bad_mash', `a mash options could not be read: ${errorText(error)}`);
  }
  const { id } = own;
  if (id !== undefined && (typeof id !== 'string' || id.length === 0)) {
    refuse('bad_mash', 'a mash id is a non-empty string');
  }

  const members = Object.freeze([...packs]);
  const declared = new Map();
  for (const pack of members) {
    let memberId;
    let memberDecide;
    let memberApplies;
    try {
      memberId = pack && Object.hasOwn(pack, 'id') ? pack.id : undefined;
      memberDecide = pack && Object.hasOwn(pack, 'decide') ? pack.decide : undefined;
      memberApplies = pack && Object.hasOwn(pack, 'appliesTo') ? pack.appliesTo : undefined;
    } catch (error) {
      refuse('bad_mash', `a member could not be read: ${errorText(error)}`);
    }
    if (typeof memberDecide !== 'function') refuse('bad_mash', 'a member has no decide()');
    if (typeof memberId !== 'string' || memberId.length === 0) refuse('bad_mash', 'a member has no id');
    // A member's hook table crosses the same door a pack's does at load, so a
    // mash cannot accept a hook the loader would have refused. The returned
    // copy is the table every later pass uses, never `pack.hooks` again.
    const memberHooks = packHooks(pack, memberId);
    declared.set(pack, Object.freeze({
      id: memberId,
      decide: memberDecide,
      appliesTo: typeof memberApplies === 'function' ? memberApplies : null,
      hooks: memberHooks,
    }));
  }

  const name = id ?? `mash(${members.map((pack) => declared.get(pack).id).join('+')})`;

  // appliesTo is member code the mash calls twice, and a throw in a predicate
  // used to escape as an engine error. A refusal is the member's own answer and
  // passes through; anything else is bad_mash, because the mash chose to call it.
  const applies = (member, event) => {
    if (!member.appliesTo) return true;
    try {
      return member.appliesTo(event);
    } catch (error) {
      if (isRefusal(error)) throw error;
      refuse('bad_mash', `${member.id}.appliesTo: ${errorText(error)}`);
    }
  };

  return Object.freeze({
    id: name,
    title: `a mash of ${members.length}`,
    // The members are carried, not hidden. The harness asserts each one
    // against the registry, so a mash cannot smuggle a pack the registry
    // never approved inside a pack it did.
    members,

    appliesTo(event) {
      return members.some((pack) => applies(declared.get(pack), event));
    },

    decide(context) {
      if (!context || typeof context !== 'object' || Array.isArray(context) || !context.event || typeof context.event !== 'object' || Array.isArray(context.event)) {
        refuse('bad_event', 'a mash decides an event object');
      }
      const { event } = context;
      const considered = [];
      let winner = null;

      for (const pack of members) {
        const member = declared.get(pack);
        if (!applies(member, event)) continue;
        // A member is a pack, so its decision crosses the same door. Without
        // this, an action the contract refuses is merely not the most
        // restrictive, and a missing reason is laundered into `${member.id}: `.
        // The call is member code too: a refusal is the member's own answer and
        // stops the mash, while any other throw is bad_mash and names it.
        let raw;
        try {
          raw = member.decide(context);
        } catch (error) {
          if (isRefusal(error)) throw error;
          refuse('bad_mash', `${member.id}.decide: ${errorText(error)}`);
        }
        const decided = assertDecision(raw);
        considered.push({ pack: member.id, action: decided.action });
        if (!winner || RESTRICTIVENESS[decided.action] > RESTRICTIVENESS[winner.decided.action]) {
          winner = { id: member.id, decided };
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
        reason: `${winner.id}: ${winner.decided.reason}`.trim(),
        key: winner.decided.key ?? event.key ?? null,
        extra: { ...(winner.decided.extra ?? {}), mash: { decidedBy: winner.id, considered } },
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
              .filter((pack) => {
                const member = declared.get(pack);
                return Object.hasOwn(member.hooks, point) && typeof member.hooks[point] === 'function';
              })
              .map((pack) => {
                const member = declared.get(pack);
                return { id: member.id, fn: member.hooks[point] };
              });
            return [point, fns.length === 0 ? undefined : (context) => {
              for (const { id, fn } of fns) callHook(fn, `${id} at ${point}`, context);
            }];
          })
          .filter(([, fn]) => fn),
      ),
    ),
  });
}
