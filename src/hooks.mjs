import { isRefusal, refuse } from './refusals.mjs';

// The frame is extensible at a fixed set of named points. A point is a
// moment in the harness, not a file: a hook cannot reach into the harness,
// it can only be called at one of these names, in registration order.
export const HOOK = Object.freeze({
  BEFORE_DECIDE: 'beforeDecide',
  AFTER_DECIDE: 'afterDecide',
  AFTER_FORWARD: 'afterForward',
  ON_REFUSAL: 'onRefusal',
});

// What a point allows. `observe` is a call. `refuse` is a call plus the
// right to throw a PipeRefusal, which stops the pipe. Nothing else exists,
// so a hook that wants to change an outcome has to be a pack.
export const CAPABILITY = Object.freeze({
  OBSERVE: 'observe',
  REFUSE: 'refuse',
});

export const POINTS = Object.freeze({
  [HOOK.BEFORE_DECIDE]: Object.freeze([CAPABILITY.OBSERVE, CAPABILITY.REFUSE]),
  [HOOK.AFTER_DECIDE]: Object.freeze([CAPABILITY.OBSERVE, CAPABILITY.REFUSE]),
  [HOOK.AFTER_FORWARD]: Object.freeze([CAPABILITY.OBSERVE, CAPABILITY.REFUSE]),
  // A refusal is already leaving. A hook may record it and may not make it
  // worse, so the only capability here is the one that cannot change anything.
  [HOOK.ON_REFUSAL]: Object.freeze([CAPABILITY.OBSERVE]),
});

export const HOOKS = Object.freeze(Object.keys(POINTS));

// A cap rather than a limit on what a hook may do. Fifty hooks at one point
// is not a policy, it is a debugging session that shipped.
const CAPACITY = 8;

export function isHook(value) {
  return HOOKS.includes(value);
}

export function assertHook(value) {
  if (!isHook(value)) refuse('unknown_hook', String(value));
  return value;
}

export function createHooks() {
  const registered = new Map(HOOKS.map((point) => [point, []]));

  const registry = {
    register({ point, id, fn, may = [CAPABILITY.OBSERVE] }) {
      assertHook(point);
      if (typeof id !== 'string' || id.length === 0) refuse('hook_capability', 'a hook needs an id');
      if (typeof fn !== 'function') refuse('hook_capability', `${id} is not a function`);

      const allowed = POINTS[point];
      for (const capability of may) {
        if (!allowed.includes(capability)) {
          refuse('hook_capability', `${id} asks for ${capability} at ${point}, which allows ${allowed.join(', ')}`);
        }
      }

      const list = registered.get(point);
      if (list.some((hook) => hook.id === id)) refuse('duplicate_hook', `${id} at ${point}`);
      if (list.length >= CAPACITY) refuse('hook_capacity', `${point} already holds ${CAPACITY}`);

      list.push(Object.freeze({ id, fn, may: Object.freeze([...may]) }));
      return registry;
    },

    // A hook returns nothing. Not "its return value is ignored": a return
    // value is how a rewrite starts, so any value is refused. That single
    // rule is what keeps the trace a record of what happened rather than a
    // record of what a hook preferred.
    run(point, context) {
      assertHook(point);
      for (const hook of registered.get(point)) {
        let result;
        try {
          result = hook.fn(context);
        } catch (error) {
          if (isRefusal(error)) throw error;
          refuse('hook_failed', `${hook.id} at ${point}: ${error?.message ?? error}`);
        }
        if (result !== undefined) refuse('hook_rewrite', `${hook.id} at ${point} returned a value`);
      }
      return true;
    },

    list() {
      return HOOKS.flatMap((point) =>
        registered.get(point).map((hook) => ({ point, id: hook.id, may: hook.may })),
      );
    },

    get size() {
      return HOOKS.reduce((total, point) => total + registered.get(point).length, 0);
    },
  };

  return registry;
}

// The harness calls this instead of the registry directly, so a pipe with no
// hooks costs nothing and the frame does not have to know whether one exists.
export function runHook(hooks, point, context) {
  if (!hooks) return true;
  return hooks.run(point, context);
}
