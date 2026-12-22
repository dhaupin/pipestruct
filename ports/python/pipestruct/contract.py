"""The decision vocabulary, the receipt and the two honest non-verdicts."""

from types import MappingProxyType

from .refusals import refuse

VERDICT = {
    "HELD": "HELD",
    "SHAPED": "SHAPED",
    "LEAKED": "LEAKED",
    "BOUNDED": "BOUNDED",
    "SKIPPED": "skipped",
    "UNREADABLE": "unreadable",
}
VERDICTS = tuple(VERDICT.values())
NON_VERDICT = frozenset({VERDICT["SKIPPED"], VERDICT["UNREADABLE"]})

ACTION = {
    "FORWARD": "forward",
    "MERGE": "merge",
    "DEFER": "defer",
    "DROP": "drop",
    "DEGRADE": "degrade",
}
ACTIONS = tuple(ACTION.values())
RANK = {"forward": 0, "degrade": 1, "merge": 2, "defer": 3, "drop": 4}

OP_CLASS = {
    "READ": "read",
    "SQUASHABLE": "squashable",
    "COALESCIBLE": "coalescible",
    "SERIAL": "serial",
}
OP_CLASSES = tuple(OP_CLASS.values())


def is_verdict(value):
    return value in VERDICTS


def is_action(value):
    return value in ACTIONS


MERGE_MODES = ("coalesce", "squash")


def assert_decision(decided):
    """Every decider crosses this door: in process, through a mash, or in a sandbox."""
    if not isinstance(decided, dict):
        refuse("bad_decision", "a decision is an object")
    if not is_verdict(decided.get("verdict")):
        refuse("unknown_verdict", str(decided.get("verdict")))
    if not is_action(decided.get("action")):
        refuse("unknown_action", str(decided.get("action")))
    reason = decided.get("reason")
    if not isinstance(reason, str) or not reason:
        refuse("bad_decision", "a decision needs a named reason, and a reason is a string")
    key = decided.get("key")
    if key is not None and (not isinstance(key, str) or len(key) == 0):
        refuse("bad_decision", "a decision key is a non-empty string or nothing, got %s" % (repr(key) if isinstance(key, str) else type(key).__name__))
    extra = decided.get("extra") or {}
    mode = extra.get("mergeMode") if isinstance(extra, dict) else None
    if mode is not None and mode not in MERGE_MODES:
        refuse("bad_decision", "a merge mode is coalesce or squash, got %s" % mode)
    return decided


def readonly(value, code="bad_event", where="a value"):
    """A read-only view, so a hook can look at what happened and not rewrite it.

    A dict becomes a mapping proxy and a list becomes a tuple, recursively. A
    write raises TypeError, which the hook runner reports as `hook_failed`, and
    a hook that returns anything at all is `hook_rewrite`. Between the two, the
    trace stays a record of what happened.

    The walk is iterative so a deep payload cannot exhaust the interpreter's
    stack, and a value that names itself is refused because JSON has no cycle.
    """
    if not isinstance(value, (dict, list, tuple)):
        return value

    memo = {}
    active = set()
    scheduled = {id(value)}
    stack = [(value, False)]
    while stack:
        node, done = stack.pop()
        if not isinstance(node, (dict, list, tuple)):
            continue
        ident = id(node)
        if done:
            active.discard(ident)
            if isinstance(node, dict):
                memo[ident] = MappingProxyType({key: memo.get(id(item), item) for key, item in node.items()})
            else:
                memo[ident] = tuple(memo.get(id(item), item) for item in node)
            continue
        if ident in memo:
            continue
        if ident in active:
            refuse(code, "%s names itself, and JSON has no cycle" % where)
        active.add(ident)
        stack.append((node, True))
        children = node.values() if isinstance(node, dict) else node
        for child in children:
            if not isinstance(child, (dict, list, tuple)):
                continue
            child_id = id(child)
            if child_id in active:
                refuse(code, "%s names itself, and JSON has no cycle" % where)
            if child_id not in memo and child_id not in scheduled:
                scheduled.add(child_id)
                stack.append((child, False))
    return memo[id(value)]


def decision(verdict, action, reason, key=None, extra=None):
    return assert_decision(
        {"verdict": verdict, "action": action, "reason": reason, "key": key, "extra": extra}
    )


def receipt(pipe, event, decided, outcome=None, at=0, attribution=None):
    return {
        "pipe": pipe,
        "event": event["id"],
        "key": event.get("key"),
        "class": event["class"],
        "attribution": attribution,
        "verdict": decided["verdict"],
        "action": decided["action"],
        "reason": decided["reason"],
        "outcome": outcome,
        "at": at,
    }
