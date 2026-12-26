"""One pipe over a list of events.

The harness owns the order of operations: plan the trace entry, apply the
pack's decision, then settle. The trace is therefore never behind the effect.
"""

from .contract import ACTION, OP_CLASS, VERDICT, assert_decision, decision, is_action, is_verdict, readonly, receipt
from .hooks import HOOK, pack_hooks, run_hook, run_pack_hooks
from .levers import BudgetView, coalesce, create_budget, defer_event, squash
from .refusals import Refusal, refuse
from .trace import create_trace


def _attribute_for(traveler, pack, budget):
    return {
        "consumer": traveler["id"] if traveler else pack["id"],
        "capability": "pipe:%s" % pack["id"],
        "budget": budget.limit,
        "remaining": budget.remaining,
    }


def normalize(raw):
    if not isinstance(raw, dict):
        refuse("bad_event", str(raw))
    ident = raw.get("id")
    if not isinstance(ident, str) or not ident:
        refuse("bad_event", "event.id")
    klass = raw.get("class")
    if not isinstance(klass, str):
        refuse("bad_event", "%s has no class" % ident)
    if klass not in OP_CLASS.values():
        refuse("bad_event", "%s has unknown class %s" % (ident, klass))
    key = raw.get("key")
    if key is not None and (not isinstance(key, str) or not key):
        shown = repr(key) if isinstance(key, str) else "a %s" % type(key).__name__
        refuse("bad_event", "%s has key %s, and a key is a non-empty string or nothing" % (ident, shown))
    seq = raw.get("seq")
    if seq is not None and (not isinstance(seq, int) or isinstance(seq, bool)):
        refuse("bad_event", "%s has seq %r, and a sequence is a whole number" % (ident, seq))
    return {
        "id": ident,
        "key": key,
        "class": klass,
        "op": raw.get("op"),
        "seq": 0 if seq is None else seq,
        "payload": raw.get("payload"),
    }


def run_pipe(pack, events, rendering, budget=None, tier="private", at=0, trace=None,
             traveler=None, mode="live", pace=None, hooks=None):
    if budget is None:
        budget = create_budget(100)
    # A pack's own hooks are validated before the first event, so a bad hook
    # cannot fail halfway through a run.
    pack_hooks(pack)
    try:
        return _run(pack, events, rendering, budget, tier, at, trace, traveler, mode, pace, hooks)
    except Refusal as refusal:
        # A hook may record a refusal, and may not replace one. A failure inside
        # the hook is swallowed here so the original refusal is what a caller
        # sees.
        seen = {"pipe": pack["id"], "error": refusal, "tier": tier}
        for observe in (
            lambda: run_pack_hooks(pack, HOOK["ON_REFUSAL"], seen),
            lambda: run_hook(hooks, HOOK["ON_REFUSAL"], seen),
        ):
            try:
                observe()
            except Exception:  # noqa: BLE001 - the original refusal outranks the observer
                pass
        raise


def _run(pack, events, rendering, budget, tier, at, trace, traveler, mode, pace, hooks):
    t = trace if trace is not None else create_trace(pipe=pack["id"], tier=tier, mode=mode, budget=budget.limit)
    pack_budget = BudgetView(budget)
    receipts = []
    pending = {}
    queue = []
    state = {}
    clock = at

    for raw in events:
        event = normalize(raw)
        run_pack_hooks(pack, HOOK["BEFORE_DECIDE"], {"pipe": pack["id"], "event": readonly(event), "tier": tier})
        run_hook(hooks, HOOK["BEFORE_DECIDE"], {"pipe": pack["id"], "event": readonly(event), "tier": tier})
        decided = pack["decide"]({"event": event, "state": state, "budget": pack_budget, "at": clock})
        # The one boundary every decider crosses, in process or in a sandbox.
        assert_decision(decided)
        # A merge is a promise about the event, not only about the decision:
        # the flush would refuse it after earlier events had already settled.
        if decided["action"] == ACTION["MERGE"]:
            mode = (decided.get("extra") or {}).get("mergeMode", "coalesce")
            wanted = OP_CLASS["SQUASHABLE"] if mode == "squash" else OP_CLASS["COALESCIBLE"]
            if event["class"] != wanted:
                refuse("bad_decision", "%s is %s, and a %s merge needs a %s event"
                       % (event["id"], event["class"], mode, wanted))
        # A decision and an outcome are frozen for the same reason the event is:
        # a hook that could rewrite either would make the trace a record of what
        # a hook preferred.
        seen = {"pipe": pack["id"], "event": readonly(event), "decided": readonly(decided), "tier": tier}
        run_pack_hooks(pack, HOOK["AFTER_DECIDE"], seen)
        run_hook(hooks, HOOK["AFTER_DECIDE"], seen)

        t["plan"]({
            "event": event["id"],
            "key": event["key"],
            "class": event["class"],
            "seq": event["seq"],
            "action": decided["action"],
            "verdict": decided["verdict"],
            "reason": decided["reason"],
            "attribution": _attribute_for(traveler, pack, budget),
        })

        action = decided["action"]
        if action == ACTION["MERGE"]:
            key = event["key"] or event["id"]
            slot = pending.setdefault(key, {"mode": (decided.get("extra") or {}).get("mergeMode", "coalesce"),
                                            "events": []})
            slot["events"].append(event)
            receipts.append(receipt(pack["id"], event, decided, at=clock,
                                    attribution=_attribute_for(traveler, pack, budget)))
        elif action == ACTION["DEFER"]:
            queue.append(defer_event(event, at=clock, max_age_ms=(decided.get("extra") or {}).get("maxAgeMs")))
            receipts.append(receipt(pack["id"], event, decided, at=clock,
                                    attribution=_attribute_for(traveler, pack, budget)))
        elif action in (ACTION["FORWARD"], ACTION["DEGRADE"]):
            outcome = _settle_forward(pack, event, decided, rendering, budget, t, receipts,
                                      clock, pace, traveler, hooks, tier)
            if outcome["deferred"]:
                queue.append(defer_event(event, at=clock, max_age_ms=outcome["maxAgeMs"]))
        elif action == ACTION["DROP"]:
            t["settle"](event["id"], {"dropped": True, "reason": decided["reason"]})
            receipts.append(receipt(pack["id"], event, decided, at=clock,
                                    attribution=_attribute_for(traveler, pack, budget)))
        else:
            refuse("unknown_action", str(action))

        clock += 1

    # The merge flush comes after the loop, in insertion order of the keys, one
    # settle per key. This ordering is normative.
    for key, slot in pending.items():
        merged = (squash(slot["events"]) if slot["mode"] == "squash" else coalesce(slot["events"]))["merged"][0]
        decided = decision(
            verdict=VERDICT["SHAPED"],
            action=ACTION["FORWARD"],
            reason=("squashed %s writes of %s" % (len(slot["events"]), key) if slot["mode"] == "squash"
                    else "coalesced %s writes of %s" % (len(slot["events"]), key)),
            key=key,
        )
        outcome = _settle_forward(pack, merged, decided, rendering, budget, t, receipts, clock, pace,
                                  traveler, hooks, tier)
        if outcome["deferred"]:
            queue.append(defer_event(merged, at=clock, max_age_ms=outcome["maxAgeMs"]))
        clock += 1

    return {"receipts": receipts, "trace": t["to_dict"](), "state": state, "queue": queue}


def _settle_forward(pack, event, decided, rendering, budget, t, receipts, at, pace, traveler, hooks, tier):
    # Pacing is the outside world's limit and the budget is the frame's own, so
    # pacing is asked first: a call that never happens must not spend a budget.
    if rendering["dials"] and pace is not None and not pace.take(1):
        paced = decision(verdict=VERDICT["BOUNDED"], action=ACTION["DEFER"], reason="paced, no token",
                         key=event.get("key"), extra={"maxAgeMs": 30000})
        t["settle"](event["id"], {"deferred": True, "reason": paced["reason"]})
        receipts.append(receipt(pack["id"], event, paced, at=at,
                                attribution=_attribute_for(traveler, pack, budget)))
        return {"deferred": True, "maxAgeMs": paced["extra"]["maxAgeMs"]}

    if not budget.spend(1):
        bounded = decision(verdict=VERDICT["BOUNDED"], action=ACTION["DEFER"],
                           reason="budget exhausted, deferred", key=event.get("key"),
                           extra={"maxAgeMs": 60000})
        t["settle"](event["id"], {"deferred": True, "reason": bounded["reason"]})
        receipts.append(receipt(pack["id"], event, bounded, at=at,
                                attribution=_attribute_for(traveler, pack, budget)))
        return {"deferred": True, "maxAgeMs": bounded["extra"]["maxAgeMs"]}

    outcome = rendering["send"](event)
    if not isinstance(outcome, dict):
        refuse("bad_event", "a rendering returned no outcome for %s" % event["id"])
    seen = {"pipe": pack["id"], "event": readonly(event), "decided": readonly(decided),
            "outcome": readonly(outcome), "tier": tier}
    run_pack_hooks(pack, HOOK["AFTER_FORWARD"], seen)
    run_hook(hooks, HOOK["AFTER_FORWARD"], seen)
    t["settle"](event["id"], outcome)
    receipts.append(receipt(pack["id"], event, decided, outcome=outcome["rendering"], at=at,
                            attribution=_attribute_for(traveler, pack, budget)))
    return {"deferred": False}
