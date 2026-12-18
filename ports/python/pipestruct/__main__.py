"""The port's CLI: a conformance run, and one pipe over a table pack."""

import argparse
import json
import os
import sys

from .conformance import run_all
from .harness import run_pipe
from .levers import create_budget
from .refusals import Refusal
from .renderings import create_renderings, resolve_rendering
from .table import pack_from_table

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
CASE_DIR = os.path.join(ROOT, "spec", "conformance", "cases")


def main(argv=None):
    parser = argparse.ArgumentParser(prog="pipestruct", description="the pipe, in Python")
    sub = parser.add_subparsers(dest="verb", required=True)

    conform = sub.add_parser("conformance", help="run the shared case files")
    conform.add_argument("case_dir", nargs="?", default=CASE_DIR)

    run = sub.add_parser("run", help="one pipe over a table pack")
    run.add_argument("--pack", required=True, help="a JSON table pack")
    run.add_argument("--events", required=True, help="a JSON list of events")
    run.add_argument("--budget", type=int, default=100)
    run.add_argument("--rendering", default="virtual")
    run.add_argument("--tier", default="private")

    args = parser.parse_args(argv)
    try:
        if args.verb == "conformance":
            result = run_all(args.case_dir)
            print(json.dumps(result, indent=2))
            return 0 if result["ok"] else 1
        with open(args.pack, encoding="utf-8") as handle:
            pack = pack_from_table(json.load(handle))
        with open(args.events, encoding="utf-8") as handle:
            events = json.load(handle)
        rendering = resolve_rendering(create_renderings(), args.rendering, tier=args.tier)
        print(json.dumps(run_pipe(pack, events, rendering, create_budget(args.budget), tier=args.tier), indent=2))
        return 0
    except Refusal as refusal:
        print(json.dumps(refusal.to_dict(), indent=2), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
