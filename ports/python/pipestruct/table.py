"""A pack whose logic is data, so a case file can name a pack a port can run.

Matching is equality on primitives and nothing else: a richer predicate would
be a language, and a language is what a port gets wrong.
"""

from .contract import decision
from .refusals import refuse

_PRIMITIVES = (str, int, float, bool, type(None))


def _assert_when(label, when):
    # A `when` is a map of field to primitive, and it names at least one field.
    # An empty one matches every event and shadows the fallback the loader
    # requires, which is the mistake the engine refuses at load too.
    if not isinstance(when, dict):
        refuse("bad_manifest", "%s must be an object of field to primitive" % label)
    if not when:
        refuse("bad_manifest", "%s names no field, so it would match every event and the fallback would be dead" % label)
    for field, value in when.items():
        if not isinstance(value, _PRIMITIVES):
            refuse("bad_manifest", "rule for %s matches on %s, and a table matches on equality only"
                   % (field, type(value).__name__))


def _matches(when, event):
    for field, value in when.items():
        if not isinstance(value, _PRIMITIVES):
            refuse("bad_manifest", "rule for %s matches on %s, and a table matches on equality only"
                   % (field, type(value).__name__))
        if event.get(field) != value:
            return False
    return True


def _assert_answer(label, answer):
    for field in ("verdict", "action", "reason"):
        value = answer.get(field) if isinstance(answer, dict) else None
        if not isinstance(value, str) or not value:
            refuse("bad_manifest", "%s.%s must be a non-empty string" % (label, field))
    key = answer.get("key") if isinstance(answer, dict) else None
    if key is not None and (not isinstance(key, str) or not key):
        refuse("bad_manifest", "%s.key must be a non-empty string or null" % label)
    extra = answer.get("extra") if isinstance(answer, dict) else None
    if extra is not None:
        if not isinstance(extra, dict):
            refuse("bad_manifest", "%s.extra must be an object or null" % label)
        mode = extra.get("mergeMode")
        if mode is not None and mode not in ("coalesce", "squash"):
            refuse("bad_manifest", "%s.extra.mergeMode is coalesce or squash, got %s" % (label, mode))


def pack_from_table(spec):
    if not isinstance(spec, dict):
        refuse("bad_manifest", "a table pack is an object carrying an id, rules and a fallback")
    ident = spec.get("id")
    if not isinstance(ident, str) or not ident:
        refuse("bad_manifest", "a table pack needs an id")
    rules = spec.get("rules")
    if not isinstance(rules, list):
        refuse("bad_manifest", "%s: rules must be an array" % ident)
    fallback = spec.get("fallback")
    if not isinstance(fallback, dict):
        refuse("bad_manifest", "%s: a table must carry a fallback for the events no rule matches" % ident)
    _assert_answer("%s: fallback" % ident, fallback)

    for index, rule in enumerate(rules):
        if not isinstance(rule, dict):
            refuse("bad_manifest", "%s: rule %s is not an object" % (ident, index))
        _assert_when("%s: rule %s when" % (ident, index), rule.get("when"))
        has_then = "then" in rule
        has_refuse = "refuse" in rule
        if has_then == has_refuse:
            refuse("bad_manifest", "%s: rule %s must carry exactly one of then or refuse" % (ident, index))
        if has_refuse and (not isinstance(rule["refuse"], str) or not rule["refuse"]):
            refuse("bad_manifest", "%s: rule %s refuse must be a code" % (ident, index))
        if has_then:
            _assert_answer("%s: rule %s then" % (ident, index), rule["then"])

    def decide(context):
        if not isinstance(context, dict) or not isinstance(context.get("event"), dict):
            refuse("bad_event", "%s: a table decides an event object" % ident)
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
        return decision(
            verdict=fallback["verdict"],
            action=fallback["action"],
            reason=fallback["reason"],
            key=fallback.get("key"),
            extra=fallback.get("extra"),
        )

    return {
        "id": ident,
        "title": spec.get("title"),
        "properties": spec.get("properties", []),
        "appliesTo": lambda event: True,
        "decide": decide,
    }
