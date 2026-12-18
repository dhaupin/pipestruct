"""Run the shared case files. A case whose pack is a JavaScript module is
reported as skipped, never as passed: a port that counted those as green would
be claiming a test it did not run."""

import glob
import json
import os

from .harness import run_pipe
from .levers import create_budget
from .refusals import Refusal, vocabulary
from .renderings import create_renderings, resolve_rendering
from .table import pack_from_table


def run_case(case):
    ident = case.get("id", "unnamed")
    given = case.get("given", {})
    spec = given.get("pack")
    if not isinstance(spec, dict):
        return {"id": ident, "skipped": "names a pack this port cannot load: %s" % spec}

    rendering_name = given.get("rendering", "virtual")
    try:
        rendering = resolve_rendering(
            create_renderings(),
            rendering_name,
            tier=given.get("tier", "private"),
            armed_key="conformance" if rendering_name != "virtual" else None,
        )
        pack = pack_from_table(spec)
        run_pipe(
            pack,
            case["events"],
            rendering,
            create_budget(given.get("budget", 100)),
            tier=given.get("tier", "private"),
        )
    except Refusal as refusal:
        expected = case.get("expect", {}).get("refuses")
        if expected is None:
            return {"id": ident, "failed": "refused %s, and the case expected receipts" % refusal.code}
        if refusal.code != expected:
            return {"id": ident, "failed": "refused %s, the case expects %s" % (refusal.code, expected)}
        return {"id": ident, "passed": True}

    expected_refusal = case.get("expect", {}).get("refuses")
    if expected_refusal:
        return {"id": ident, "failed": "expected a refusal of %s, and the run completed" % expected_refusal}

    receipts = run_pipe(
        pack_from_table(spec),
        case["events"],
        rendering,
        create_budget(given.get("budget", 100)),
        tier=given.get("tier", "private"),
    )["receipts"]
    expected = case["expect"]["receipts"]
    if len(receipts) != len(expected):
        return {"id": ident, "failed": "expected %s receipts, got %s" % (len(expected), len(receipts))}
    for index, want in enumerate(expected):
        for field, value in want.items():
            if receipts[index].get(field) != value:
                return {"id": ident, "failed": "receipt %s.%s is %r, the case expects %r"
                        % (index, field, receipts[index].get(field), value)}
    return {"id": ident, "passed": True}


def run_all(case_dir):
    results = [run_case(json.load(open(path, encoding="utf-8")))
               for path in sorted(glob.glob(os.path.join(case_dir, "*.json")))]
    passed = [item for item in results if item.get("passed")]
    skipped = [item for item in results if "skipped" in item]
    failed = [item for item in results if "failed" in item]
    claimed = vocabulary()
    return {"ran": len(results), "passed": len(passed), "skipped": skipped, "failed": failed,
            "vocabulary": claimed,
            "ok": not failed and claimed["rejects_unregistered"] and not claimed["invented"]}
