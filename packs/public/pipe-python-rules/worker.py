"""The child half of a worker pack. It speaks `spec/worker.md` and nothing else.

The parent hands this process one init line and one event at a time. It never
hands over the budget, the trace, the rendering, the fabric or a credential,
because none of them are in this process or in the protocol. Whatever this
program answers, the parent decides what that answer is allowed to mean.
"""

import json
import sys


def _reject_constant(value):
    # `json` accepts NaN and Infinity by default. They are not JSON, and the
    # JavaScript parent refuses the line they produce.
    raise ValueError("not JSON: %s" % value)


def _loads(text):
    return json.loads(text, parse_constant=_reject_constant)


def emit(message):
    try:
        line = json.dumps(message, allow_nan=False)
    except (TypeError, ValueError):
        line = '{"kind":"refused","code":"worker_protocol","detail":"a worker message could not be serialized"}'
        sys.stdout.write(line + "\n")
        sys.stdout.flush()
        sys.exit(2)
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


def die(code, detail=None):
    emit({"kind": "refused", "code": code, "detail": detail})
    sys.exit(2)


def _text(value):
    return isinstance(value, str) and len(value) > 0


def _decision(value, where):
    if not isinstance(value, dict):
        die("bad_manifest", "%s must be a decision object" % where)
    for field in ("verdict", "action", "reason"):
        if not _text(value.get(field)):
            die("bad_manifest", "%s needs a string %s" % (where, field))
    key = value.get("key")
    if key is not None and not _text(key):
        die("bad_manifest", "%s key must be a non-empty string or null" % where)
    extra = value.get("extra")
    if extra is not None:
        if not isinstance(extra, dict):
            die("bad_manifest", "%s extra must be an object or null" % where)
        mode = extra.get("mergeMode")
        if mode is not None and mode not in ("coalesce", "squash"):
            die("bad_manifest", "%s mergeMode must be coalesce or squash" % where)
    return dict(value)


def load_rules(path):
    try:
        with open(path, encoding="utf-8") as handle:
            document = _loads(handle.read())
    except (OSError, ValueError) as error:
        die("bad_manifest", "%s: %s" % (path, error))
    if not isinstance(document, dict):
        die("bad_manifest", "%s must be an object" % path)
    if not _text(document.get("id")):
        die("bad_manifest", "%s needs an id" % path)
    fallback = _decision(document.get("fallback"), "%s fallback" % path)
    rules = document.get("rules")
    if not isinstance(rules, list):
        die("bad_manifest", "%s rules must be a list" % path)
    for index, rule in enumerate(rules):
        where = "%s rules[%d]" % (path, index)
        if not isinstance(rule, dict) or not isinstance(rule.get("when"), dict) or not rule["when"]:
            die("bad_manifest", "%s needs a non-empty when object" % where)
        _decision(rule.get("then"), "%s then" % where)
    return {"id": document["id"], "fallback": fallback, "rules": rules}


def matches(when, event):
    return all(event.get(field) == value for field, value in when.items())


def decide(pack, event):
    for rule in pack["rules"]:
        if matches(rule["when"], event):
            return dict(rule["then"])
    return dict(pack["fallback"])


def main():
    lines = [line for line in sys.stdin.read().split("\n") if line.strip()]
    if not lines:
        die("worker_protocol", "no init message")

    try:
        init = _loads(lines.pop(0))
    except ValueError:
        die("worker_protocol", "the first message was not JSON")
    if not isinstance(init, dict):
        die("worker_protocol", "the first message was not an object")
    if init.get("kind") != "init":
        die("worker_protocol", "the first message was not init")
    if init.get("worker") != 1:
        die("worker_protocol", "worker %r is not 1" % (init.get("worker"),))
    if init.get("role") != "packs":
        die("worker_role", "role %r is not packs" % (init.get("role"),))
    permissions = init.get("permissions")
    if not isinstance(permissions, list) or not all(_text(permission) for permission in permissions):
        die("worker_role", "the init permissions is a list of names")
    if "decide" not in permissions:
        die("worker_role", "the init grants no decide")

    label = init.get("pack")
    if not _text(label):
        die("worker_role", "no pack label was given")
    pack = load_rules(label)
    emit({"kind": "ready", "worker": 1, "id": pack["id"]})

    for line in lines:
        try:
            message = _loads(line)
        except ValueError:
            die("worker_protocol", "an event was not JSON")
        if not isinstance(message, dict):
            die("worker_protocol", "an event was not an object")
        if message.get("kind") != "event":
            die("worker_protocol", "unknown message %r" % (message.get("kind"),))
        event = message.get("event")
        if not isinstance(event, dict):
            die("worker_protocol", "an event message carries an event object")
        try:
            emit({"kind": "decided", "decision": decide(pack, event)})
        except Exception as error:  # a rule shape this child did not anticipate
            die("worker_protocol", "the python rule raised: %s" % error)


if __name__ == "__main__":
    main()
