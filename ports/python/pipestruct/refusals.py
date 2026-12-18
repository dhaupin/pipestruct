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
