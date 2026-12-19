"""A pack whose logic is data, so a case file can name a pack a port can run.

Matching is equality on primitives and nothing else: a richer predicate would
be a language, and a language is what a port gets wrong.
"""

from .contract import decision
from .refusals import refuse

FALLBACK = {"verdict": "HELD", "action": "forward", "reason": "no rule matched"}
_PRIMITIVES = (str, int, float, bool, type(None))


def _matches(when, event):
    for field, value in when.items():
        if not isinstance(value, _PRIMITIVES):
            refuse("bad_manifest", "rule for %s matches on %s, and a table matches on equality only"
                   % (field, type(value).__name__))
        if event.get(field) != value:
            return False
    return True


def pack_from_table(spec):
    ident = spec.get("id")
    if not isinstance(ident, str) or not ident:
        refuse("bad_manifest", "a table pack needs an id")
    rules = spec.get("rules")
    if not isinstance(rules, list):
        refuse("bad_manifest", "%s: rules must be an array" % ident)

    for index, rule in enumerate(rules):
        if not isinstance(rule, dict):
            refuse("bad_manifest", "%s: rule %s is not an object" % (ident, index))
        if not isinstance(rule.get("when"), dict):
            refuse("bad_manifest", "%s: rule %s has no when" % (ident, index))
        has_then = "then" in rule
        has_refuse = "refuse" in rule
        if has_then == has_refuse:
            refuse("bad_manifest", "%s: rule %s must carry exactly one of then or refuse" % (ident, index))
        if has_refuse and not isinstance(rule["refuse"], str):
            refuse("bad_manifest", "%s: rule %s refuse must be a code" % (ident, index))
        if has_then:
            for field in ("verdict", "action", "reason"):
                value = rule["then"].get(field) if isinstance(rule["then"], dict) else None
                if not isinstance(value, str) or not value:
                    refuse("bad_manifest", "%s: rule %s then.%s must be a non-empty string" % (ident, index, field))

    def decide(context):
        event = context["event"]
        for rule in rules:
            if not _matches(rule["when"], event):
                continue
            if "refuse" in rule:
                refuse(rule["refuse"], "%s: %s" % (event["id"], rule.get("reason", "refused by a table rule")))
            then = rule["then"]
            return decision(
                verdict=then["verdict"],
                action=then["action"],
                reason=then["reason"],
                key=then.get("key"),
                extra=then.get("extra"),
            )
        return decision(**FALLBACK)

    return {
        "id": ident,
        "title": spec.get("title"),
        "properties": spec.get("properties", []),
        "appliesTo": lambda event: True,
        "decide": decide,
    }
