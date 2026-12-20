"""The frame is extensible at a fixed set of named points.

A point is a moment in the harness, not a file: a hook cannot reach into the
harness, it can only be called at one of these names, in registration order.
`observe` is a call. `refuse` is a call plus the right to raise a Refusal, which
stops the pipe. Nothing else exists, so a hook that wants to change an outcome
has to be a pack.

The port mirrors `src/hooks.mjs`, including the rule that makes the trace a
record of what happened: a hook returns nothing, and a return value is refused
as `hook_rewrite` rather than ignored.
"""

from .refusals import Refusal, refuse

HOOK = {
    "BEFORE_DECIDE": "beforeDecide",
    "AFTER_DECIDE": "afterDecide",
    "AFTER_FORWARD": "afterForward",
    "ON_REFUSAL": "onRefusal",
}

CAPABILITY = {"OBSERVE": "observe", "REFUSE": "refuse"}

POINTS = {
    HOOK["BEFORE_DECIDE"]: (CAPABILITY["OBSERVE"], CAPABILITY["REFUSE"]),
    HOOK["AFTER_DECIDE"]: (CAPABILITY["OBSERVE"], CAPABILITY["REFUSE"]),
    HOOK["AFTER_FORWARD"]: (CAPABILITY["OBSERVE"], CAPABILITY["REFUSE"]),
    # A refusal is already leaving. A hook may record it and may not make it
    # worse, so the only capability here is the one that cannot change anything.
    HOOK["ON_REFUSAL"]: (CAPABILITY["OBSERVE"],),
}

HOOKS = tuple(POINTS)

# A cap rather than a limit on what a hook may do. Eight hooks at one point is
# not a policy, it is a debugging session that shipped.
CAPACITY = 8


def is_hook(value):
    return value in POINTS


def assert_hook(value):
    if not is_hook(value):
        refuse("unknown_hook", str(value))
    return value


def create_hooks():
    registered = {point: [] for point in HOOKS}

    def register(point, fn, ident, may=(CAPABILITY["OBSERVE"],)):
        assert_hook(point)
        if not isinstance(ident, str) or not ident:
            refuse("hook_capability", "a hook needs an id")
        if not callable(fn):
            refuse("hook_capability", "%s is not a function" % ident)

        allowed = POINTS[point]
        for capability in may:
            if capability not in allowed:
                refuse("hook_capability", "%s asks for %s at %s, which allows %s"
                       % (ident, capability, point, ", ".join(allowed)))

        held = registered[point]
        if any(hook["id"] == ident for hook in held):
            refuse("duplicate_hook", "%s at %s" % (ident, point))
        if len(held) >= CAPACITY:
            refuse("hook_capacity", "%s already holds %s" % (point, CAPACITY))

        held.append({"id": ident, "fn": fn, "may": tuple(may)})
        return registry

    def run(point, context):
        assert_hook(point)
        for hook in registered[point]:
            try:
                result = hook["fn"](context)
            except Refusal:
                raise
            except Exception as error:  # noqa: BLE001 - any other failure is hook_failed
                refuse("hook_failed", "%s at %s: %s" % (hook["id"], point, error))
            if result is not None:
                refuse("hook_rewrite", "%s at %s returned a value" % (hook["id"], point))
        return True

    def listing():
        return [{"point": point, "id": hook["id"], "may": hook["may"]}
                for point in HOOKS for hook in registered[point]]

    def size():
        return sum(len(registered[point]) for point in HOOKS)

    registry = {"register": register, "run": run, "list": listing, "size": size}
    return registry


def run_hook(hooks, point, context):
    """The harness calls this instead of the registry, so a pipe with no hooks
    costs nothing and the frame does not have to know whether one exists."""
    if hooks is None:
        return True
    return hooks["run"](point, context)


# A pack may carry its own hooks, and they are scoped to that pack's runs. A
# pack already sees every event of its own pipe through decide(), so a hook on
# its own pipe is not an escalation.
def pack_hooks(pack):
    declared = pack.get("hooks") or {}
    if not isinstance(declared, dict):
        refuse("hook_capability", "%s: hooks must be a dict" % pack.get("id", "a pack"))
    for point, fn in declared.items():
        if not is_hook(point):
            refuse("unknown_hook", "%s: %s" % (pack["id"], point))
        if not callable(fn):
            refuse("hook_capability", "%s.%s is not a function" % (pack["id"], point))
    return declared


def run_pack_hooks(pack, point, context):
    declared = pack.get("hooks")
    if not declared:
        return True
    fn = declared.get(point)
    if not fn:
        return True
    try:
        result = fn(context)
    except Refusal:
        raise
    except Exception as error:  # noqa: BLE001 - any other failure is hook_failed
        refuse("hook_failed", "%s at %s: %s" % (pack["id"], point, error))
    if result is not None:
        refuse("hook_rewrite", "%s at %s returned a value" % (pack["id"], point))
    return True
