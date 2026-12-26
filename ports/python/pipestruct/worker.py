"""The sandboxed half, in Python. Speaks `spec/worker.md` and nothing else.

The child is handed events and a pack label. It is never handed the budget, the
trace, the clock, the rendering or the fabric, because none of them are in this
process and none of them are in the protocol. Whatever it answers, the parent
decides what that answer is allowed to mean.
"""

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from pipestruct.refusals import Refusal  # noqa: E402
from pipestruct.table import pack_from_table  # noqa: E402


def emit(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


def die(code, detail=None):
    emit({"kind": "refused", "code": code, "detail": detail})
    sys.exit(2)


def main():
    lines = [line for line in sys.stdin.read().split("\n") if line.strip()]
    if not lines:
        die("worker_protocol", "no init message")

    try:
        init = json.loads(lines.pop(0))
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
    if not isinstance(permissions, list) or not all(isinstance(permission, str) and permission for permission in permissions):
        die("worker_role", "the init permissions is a list of names")
    if "decide" not in permissions:
        die("worker_role", "the init grants no decide")

    label = init.get("pack")
    try:
        with open(label, encoding="utf-8") as handle:
            pack = pack_from_table(json.load(handle))
    except (OSError, ValueError, Refusal) as error:
        die("bad_manifest", "%s: %s" % (label, error))

    emit({"kind": "ready", "worker": 1, "id": pack["id"]})

    for line in lines:
        try:
            message = json.loads(line)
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
            decided = pack["decide"]({"event": event})
        except Refusal as refusal:
            emit({"kind": "refused", "code": refusal.code, "detail": refusal.detail})
            continue
        emit({"kind": "decided", "decision": decided})


if __name__ == "__main__":
    main()
