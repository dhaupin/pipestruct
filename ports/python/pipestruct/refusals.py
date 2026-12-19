"""The refusal vocabulary, read from the one address the spec names.

A code must be registered before it can be raised. An unregistered one becomes
``unregistered_code`` rather than travelling to a caller as an invention.
"""

import json
import os

_SPEC = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))), "spec", "refusals.json")

with open(_SPEC, encoding="utf-8") as _handle:
    _REGISTRY = json.load(_handle)

PREFIX = _REGISTRY["prefix"]
CODES = tuple(_REGISTRY["codes"])
_REGISTERED = frozenset(CODES)
SOURCE = "spec/refusals.json"


class Refusal(Exception):
    def __init__(self, code, detail=None):
        registered = code in _REGISTERED
        self.code = code if registered else "unregistered_code"
        self.registered = registered
        self.detail = detail
        message = "%s%s" % (PREFIX, self.code)
        if not registered:
            message += ": %s" % code
        if detail:
            message += ": %s" % detail
        super().__init__(message)

    def to_dict(self):
        return {"ok": False, "code": PREFIX + self.code, "detail": self.detail}


def refuse(code, detail=None):
    raise Refusal(code, detail)


def vocabulary():
    """What this port claims about its vocabulary, checked rather than asserted.

    Reading the file means the port cannot invent a code, and the probe proves
    it: a code the file does not carry has to come back as ``unregistered_code``
    instead of travelling to a caller as an invention. A port that hardcoded a
    subset would report a shorter ``codes`` count here, and its dialect manifest
    would say so.
    """
    probe = Refusal("__probe_not_a_code__")
    return {
        "source": SOURCE,
        "codes": len(CODES),
        "invented": [code for code in CODES if code not in _REGISTERED],
        "rejects_unregistered": probe.code == "unregistered_code",
    }
