"""The trace is written before the forward, never assembled after the run."""

TRACE_SCHEMA = "trace: 1"


def create_trace(pipe, tier="private", mode="live", budget=None):
    entries = []

    def plan(entry):
        planned = {"phase": "plan"}
        planned.update(entry)
        entries.append(planned)

    def settle(event, outcome):
        entries.append({"phase": "settle", "event": event, "outcome": outcome})

    def to_dict():
        return {"schema": TRACE_SCHEMA, "pipe": pipe, "tier": tier, "mode": mode,
                "budget": budget, "entries": list(entries)}

    return {"pipe": pipe, "tier": tier, "mode": mode, "plan": plan, "settle": settle,
            "entries": entries, "to_dict": to_dict}
