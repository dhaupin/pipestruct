import { isRefusal, refuse, show, errorText } from './refusals.mjs';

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
  if (!isHook(value)) refuse('unknown_hook', show(value));
  return value;
}

// A hook is synchronous: the frame has no place to await one, so an async hook
// is not a slower hook, it is a hook whose work happens after the run that
// called it. The promise is disowned so its rejection cannot surface as an
// unhandled one and take the process down; the refusal names the real mistake.
export function callHook(fn, label, context, may = null) {
  let result;
  try {
    result = fn(context);
  } catch (error) {
    if (isRefusal(error)) {
      // `observe` is a call, and `refuse` is a call plus the right to throw a
      // refusal that stops the pipe. A registry hook carries the capabilities
      // it asked for, so an observe-only hook cannot stop the run by throwing
      // the same exception a refusing hook throws.
      if (may && !may.includes(CAPABILITY.REFUSE)) {
        refuse('hook_capability', `${label} is observe-only and threw ${error.code}`);
      }
      throw error;
    }
    refuse('hook_failed', `${label}: ${errorText(error)}`);
  }
  let then;
  try {
    then = result?.then;
  } catch (error) {
    refuse('hook_failed', `${label}: its return value could not be read: ${errorText(error)}`);
  }
  if (typeof then === 'function') {
    Promise.resolve(result).catch(() => {});
    refuse('hook_rewrite', `${label} returned a promise, and a hook is synchronous`);
  }
  if (result !== undefined) refuse('hook_rewrite', `${label} returned a value`);
  return true;
}

export function createHooks() {
  const registered = new Map(HOOKS.map((point) => [point, []]));

  const registry = {
    register(registration) {
      if (registration === null || typeof registration !== 'object' || Array.isArray(registration)) {
        refuse('hook_capability', 'a hook registration is an object carrying a point, an id and a function');
      }
      let ownRegistration;
      try {
        ownRegistration = { ...registration };
      } catch (error) {
        refuse('hook_capability', `a hook registration could not be read: ${errorText(error)}`);
      }
      const { point, id, fn, may = [CAPABILITY.OBSERVE] } = ownRegistration;
      assertHook(point);
      if (typeof id !== 'string' || id.length === 0) refuse('hook_capability', 'a hook needs an id');
      if (typeof fn !== 'function') refuse('hook_capability', `${id} is not a function`);
      // A capability list is a list. A string is iterable, so `may: 'observe'`
      // asked for the capability `o` and was refused for the wrong reason, and
      // a null was a bare TypeError out of a `for...of`.
      if (!Array.isArray(may)) refuse('hook_capability', `${id}: may must be a list of capabilities`);

      const allowed = POINTS[point];
      for (const capability of may) {
        if (typeof capability !== 'string' || !allowed.includes(capability)) {
          refuse('hook_capability', `${id} asks for ${show(capability)} at ${point}, which allows ${allowed.join(', ')}`);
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
      for (const hook of registered.get(point)) callHook(hook.fn, `${hook.id} at ${point}`, context, hook.may);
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

  return Object.freeze(registry);
}

// The harness calls this instead of the registry directly, so a pipe with no
// hooks costs nothing and the frame does not have to know whether one exists.
export function runHook(hooks, point, context) {
  if (!hooks) return true;
  return hooks.run(point, context);
}

// A pack may carry its own hooks, and they are scoped to that pack's runs.
// A pack already sees every event of its own pipe through decide(), so a hook
// on its own pipe is not an escalation. A hook that reached another pipe's
// events would be, which is why the harness binds these per run rather than
// registering them in the global registry.
// A pack's hook table is read once. `runPackHooks` used to read `pack.hooks`
// on every point, so a stateful getter could pass the loader's validation and
// then answer with a different function at the next call. The table is cached
// per pack object, which is the same lifetime as the pack itself.
const packHookTables = new WeakMap();

export function packHooks(pack, label = null) {
  if (pack && typeof pack === 'object' && packHookTables.has(pack)) return packHookTables.get(pack);
  // The label is the caller's already-read id when it has one. A pack's `id`
  // is extension code too, and a getter that throws while the engine is
  // building a refusal message is still an engine error.
  let who = label;
  if (typeof who !== 'string' || who.length === 0) {
    try {
      who = typeof pack?.id === 'string' && pack.id.length > 0 ? pack.id : 'a pack';
    } catch {
      who = 'a pack';
    }
  }
  let declared;
  try {
    declared = pack && Object.hasOwn(pack, 'hooks') ? pack.hooks : {};
  } catch (error) {
    refuse('hook_capability', `${who}: hooks could not be read: ${errorText(error)}`);
  }
  if (!declared || typeof declared !== 'object' || Array.isArray(declared)) {
    refuse('hook_capability', `${who}: hooks must be an object`);
  }
  let entries;
  try {
    entries = Object.entries(declared);
  } catch (error) {
    refuse('hook_capability', `${who}: hooks could not be read: ${errorText(error)}`);
  }
  const validated = {};
  for (const [point, fn] of entries) {
    if (!isHook(point)) refuse('unknown_hook', `${who}: ${point}`);
    if (typeof fn !== 'function') refuse('hook_capability', `${who}.${point} is not a function`);
    // The validated read is the copy a caller gets. The mash used to read the
    // table a second time, so a stateful getter could pass this gate and then
    // throw or return a different hook.
    validated[point] = fn;
  }
  const table = Object.freeze(validated);
  if (pack && typeof pack === 'object') packHookTables.set(pack, table);
  return table;
}

export function runPackHooks(pack, point, context) {
  // The validated table is the table every point uses. A pack that could
  // answer a different `hooks` getter on each call would be a pack the loader
  // checked once and the harness ran another time.
  const declared = pack && typeof pack === 'object' ? packHooks(pack) : null;
  if (!declared) return true;
  // A hook table is read from the fields the pack wrote, not from a prototype
  // that happens to answer to the same name. A table whose own read throws is
  // a hook failure, not an engine error, because the pack wrote it.
  let fn;
  try {
    fn = Object.hasOwn(declared, point) ? declared[point] : undefined;
  } catch (error) {
    refuse('hook_failed', `${pack.id} at ${point}: ${errorText(error)}`);
  }
  if (!fn) return true;
  return callHook(fn, `${pack.id} at ${point}`, context);
}
