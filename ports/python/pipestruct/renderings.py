"""Virtual, file and srv never dial. http and forge do, behind a key and a
transport the caller injects. Nothing in this module opens a socket."""

import json

from .refusals import refuse

DIALING = ("http", "forge")


def _size_of(event):
    payload = event.get("payload")
    if payload is None:
        return 0
    try:
        # The count is the wire's: UTF-8 bytes of the JSON a transport would
        # send, unescaped. `ensure_ascii=True` counted the \uXXXX form instead,
        # which is 18 bytes for a payload the engine counts as 13.
        return len(json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    except (TypeError, ValueError):
        refuse("bad_event", "%s carries a payload that cannot be serialized, so the virtual rendering "
                            "can neither carry it nor tell it from another write" % event.get("id", "an event"))


def create_renderings(transport=None, files=None):
    files = {} if files is None else files

    def dial(name, event):
        if not callable(transport):
            refuse("unimplemented_transport", "%s needs an injected transport" % name)
        return transport(rendering=name, event=event)

    return {
        "virtual": {
            "name": "virtual",
            "dials": False,
            "send": lambda event: {"ok": True, "rendering": "virtual", "effect": "recorded",
                                   "bytes": _size_of(event)},
        },
        "file": {
            "name": "file",
            "dials": False,
            "send": lambda event: _send_file(files, event),
        },
        "srv": {
            "name": "srv",
            "dials": False,
            "send": lambda event: {
                "ok": True,
                "rendering": "srv",
                "frame": json.dumps({"id": event["id"], "key": event.get("key"), "op": event.get("op")},
                                    separators=(",", ":")),
            },
        },
        "http": {"name": "http", "dials": True, "send": lambda event: dial("http", event)},
        "forge": {"name": "forge", "dials": True, "send": lambda event: dial("forge", event)},
    }


def _send_file(files, event):
    key = event.get("key") or event["id"]
    files[key] = event.get("payload")
    return {"ok": True, "rendering": "file", "key": key}


def resolve_rendering(renderings, name, tier="private", armed_key=None):
    # A name is a key, and a list or a dict is not one: the lookup raises
    # TypeError before the refusal can name it. The engine checks the same door.
    if not isinstance(renderings, dict) or not isinstance(name, str) or not name:
        refuse("unknown_rendering", name)
    rendering = renderings.get(name)
    if rendering is None:
        refuse("unknown_rendering", name)
    # A staging run cannot dial. That pairing is the tier's whole reason to
    # exist, so it is checked before the arming key is.
    if rendering["dials"] and tier == "staging":
        refuse("staging_dials", name)
    if rendering["dials"] and not armed_key:
        refuse("unarmed_rendering", name)
    return rendering
