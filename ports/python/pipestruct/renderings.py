"""Virtual, file and srv never dial. http and forge do, behind a key and a
transport the caller injects. Nothing in this module opens a socket."""

import json

from .refusals import refuse

DIALING = ("http", "forge")


def _size_of(payload):
    if payload is None:
        return 0
    return len(json.dumps(payload, separators=(",", ":")).encode("utf-8"))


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
                                   "bytes": _size_of(event.get("payload"))},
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
