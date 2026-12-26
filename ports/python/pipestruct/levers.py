"""The pure levers. No clock, no sockets, no state of their own."""

from .contract import OP_CLASS
from .refusals import refuse


def create_budget(limit):
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 0:
        refuse("bad_event", "budget limit must be a non-negative integer, got %s" % limit)
    return Budget(limit)


class Budget:
    def __init__(self, limit, spent=0):
        self.limit = limit
        self.spent = spent

    @property
    def remaining(self):
        return self.limit - self.spent

    @property
    def exhausted(self):
        return self.spent >= self.limit

    def spend(self, n=1):
        # A spend only ever moves the counter up. A negative or fractional count
        # is a refund or a guess, and the budget is handed to every pack.
        if not isinstance(n, int) or isinstance(n, bool) or n < 1:
            refuse("bad_spend", "a spend is a positive whole number of calls, got %s" % n)
        if self.spent + n > self.limit:
            return False
        self.spent += n
        return True


class BudgetView:
    """The budget a pack sees: it can spend, and it cannot replace the spend."""

    __slots__ = ("_budget",)

    def __init__(self, budget):
        object.__setattr__(self, "_budget", budget)

    def __getattribute__(self, name):
        if name == "_budget":
            refuse("bad_spend", "a pack cannot reach the budget behind the view")
        return object.__getattribute__(self, name)

    def __setattr__(self, name, value):
        refuse("bad_spend", "a pack cannot replace the budget it is handed")

    def _inner(self):
        return object.__getattribute__(self, "_budget")

    @property
    def limit(self):
        return self._inner().limit

    @property
    def spent(self):
        return self._inner().spent

    @property
    def remaining(self):
        return self._inner().remaining

    @property
    def exhausted(self):
        return self._inner().exhausted

    def spend(self, n=1):
        return self._inner().spend(n)


def coalesce(events):
    order = []
    latest = {}
    superseded = []
    for event in events:
        if event["class"] != OP_CLASS["COALESCIBLE"]:
            refuse("bad_event", "%s is %s, not coalescible" % (event["id"], event["class"]))
        # A keyless write is its own group, named by its id. The JavaScript
        # harness uses the same fallback, so the flush cannot disagree.
        key = event.get("key")
        if key is None:
            key = event["id"]
        if not isinstance(key, str) or not key:
            refuse("bad_event", "%s has no merge key, so there is no group to coalesce" % event["id"])
        if key in latest:
            superseded.append(latest[key]["id"])
        else:
            order.append(key)
        latest[key] = event
    return {"merged": [latest[key] for key in order], "superseded": superseded}


def squash(events, ident=None):
    merged = []
    absorbed = []
    for event in events:
        if event["class"] == OP_CLASS["SERIAL"]:
            refuse("squash_refused", event["id"])
        if event["class"] != OP_CLASS["SQUASHABLE"]:
            refuse("bad_event", "%s is %s, not squashable" % (event["id"], event["class"]))
        absorbed.append(event["id"])
    if not events:
        return {"merged": merged, "absorbed": absorbed}
    last = events[-1]
    merged.append({
        "id": ident or "squash:%s" % (last.get("key") or last["id"]),
        "key": last.get("key"),
        "class": OP_CLASS["SQUASHABLE"],
        "op": last.get("op"),
        "payload": [item for event in events for item in (event.get("payload") or [])],
        "squashedFrom": absorbed,
    })
    return {"merged": merged, "absorbed": absorbed}


def defer_event(event, at=0, max_age_ms=None):
    if not isinstance(event, dict):
        refuse("bad_event", "a deferral names an event")
    if not isinstance(at, int) or isinstance(at, bool):
        refuse("bad_event", "a deferral clock is a whole number")
    if not isinstance(max_age_ms, int) or isinstance(max_age_ms, bool) or max_age_ms <= 0:
        refuse("no_max_age", "%s was deferred with maxAgeMs=%s" % (event.get("id"), max_age_ms))
    queued = dict(event)
    queued["deferredAt"] = at
    queued["expiresAt"] = at + max_age_ms
    return queued
