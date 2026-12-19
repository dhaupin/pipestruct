"""The decision vocabulary, the receipt and the two honest non-verdicts."""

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


def decision(verdict, action, reason, key=None, extra=None):
    if not is_verdict(verdict):
        refuse("unknown_verdict", str(verdict))
    if not is_action(action):
        refuse("unknown_action", str(action))
    if not isinstance(reason, str) or not reason:
        refuse("bad_event", "a decision needs a named reason")
    return {"verdict": verdict, "action": action, "reason": reason, "key": key, "extra": extra}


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
