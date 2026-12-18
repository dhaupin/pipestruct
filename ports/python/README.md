# The Python port

A second implementation of the pipe contract. It exists to prove that `spec/conformance/cases/` is a contract rather than a description of the JavaScript engine: the same case files run against both, and the receipts have to match field for field.

```console
$ python3 -m pipestruct conformance ../../spec/conformance/cases
{
  "ran": 13,
  "passed": 7,
  "skipped": [ ... six cases that name a JavaScript pack ... ],
  "failed": [],
  "ok": true
}
```

No dependencies, no install step, Python 3.8 or newer. Run it from this directory.

## What it does

- **The decision vocabulary**, the two honest non-verdicts, and the refusal that fires when a decision uses a word outside them.
- **The settle order** from SPEC section 4, including the merge flush after the event list, the budget defer with the frame's own reason, and the trace entry planned before the effect.
- **The receipt** with its ten fields, `attribution` included, and the `trace: 1` record.
- **The refusal vocabulary**, read from `spec/refusals.json` at runtime, so the port cannot drift from the file the docs gate checks.
- **Table packs** (`pack_from_table`), which is how a case file names a pack a port can run.
- **A durable budget** (`FileLedger`), in the same file format as the JavaScript engine, so one quota can be shared across two processes in two languages.
- **Renderings** `virtual`, `file` and `srv`; `http` and `forge` refuse `unimplemented_transport` until a transport is injected.

## What it does not do, and says so

| gap | why |
|---|---|
| load a JavaScript pack | the port runs data, not `import()`. That is the point: a case that needs this engine's packs cannot be run by any other engine |
| mash, hooks, worker isolation, fabric and travelers | unported. A mash is composition over members, and a hook is a call point; neither is needed to prove the case files |
| the CLI verbs beyond `run` and `conformance` | `lint`, `layers`, `core`, `audit` and the stage gates are this repository's own checks, not the contract |

The skip list in the conformance report is the honest measure of that table: those cases name a pack the port cannot load, and they are reported as skipped rather than counted as passing.

## Parity is a test, not a claim

`test/port.test.mjs` in the repository root runs the port over every case and then compares one full run against this engine, receipt for receipt, including `attribution`, `at` and `outcome`. If the two ever disagree, the suite fails rather than the docs going quietly out of date.
