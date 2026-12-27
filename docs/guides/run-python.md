---
title: "Run it in Python"
description: "The reference port: a table pack is data, the conformance suite is the proof, and a pack can be decided in Python behind the worker wire."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
permalink: guides/run-python
layout: default
version: 1.1.0
---
# Run it in Python

`ports/python/` is a second implementation of the same contract. It runs the shared case files, so it is held to the receipts the engine produces rather than to a reading of them.

```bash
cd ports/python
python3 -m pipestruct conformance
```

The report counts what ran, what passed, and what it skipped. A case that names a JavaScript module is reported as skipped, never as passed: a port that counted those as green would be claiming a test it did not run.

## A pack as data

The port runs table packs, which are rules rather than code. That is what makes a case file portable between languages.

```json
{
  "id": "pipe-demo",
  "fallback": { "verdict": "HELD", "action": "forward", "reason": "no rule for this event" },
  "rules": [
    { "when": { "class": "coalescible" }, "then": { "verdict": "HELD", "action": "merge", "reason": "writes merge" } },
    { "when": { "class": "serial" }, "then": { "verdict": "BOUNDED", "action": "forward", "reason": "serial is paced" } }
  ]
}
```

```bash
python3 -m pipestruct run --pack ./rules.json --events ./events.json --budget 100
```

Matching is equality on primitives and nothing else. A richer predicate would be a language, and a language is what a port gets wrong.

`fallback` is the answer for an event no rule matches, and it is required. The engine will not choose it for you: a table that says nothing about the events it has no rule for is a table that forwards everything it forgot, and the receipt would carry the engine's words instead of yours. A table without one refuses as `bad_manifest` before a single event is read. The field is a decision like any other, so `{ "verdict": "LEAKED", "action": "drop", "reason": "no rule covers this event" }` is as available as a forward. Every answer is checked when the table is built, not when the first event arrives: `key` is a non-empty string or null, `extra` is an object or null, and `extra.mergeMode` is `coalesce` or `squash`. A table that gets one of those wrong is `bad_manifest` before a run starts.

## A pack decided in Python

A pack can also be decided by real Python code. Put `worker.json` beside `pack.json` and the engine will run the child:

```json
{ "command": ["python3", "worker.py"], "label": "rules.json" }
```

The command runs with the pack directory as its working directory, so `worker.py` is the file beside the manifest. The manifest still declares `entry`, and for a worker pack that entry is the Python program, not an ES module. `packstruct lint` reports it as the advisory warning `entry-foreign`, and `--deep` leaves execution to pipestruct.

`spec/worker.md` is the wire: one JSON object per line, an init gate, then one event at a time. The child answers with a decision and never sees the frame's state, budget, trace or rendering, because none of those are in its process or in the protocol. `packs/public/pipe-python-rules` is a shipped worker pack, and `test/worker-wire.test.mjs` runs it and compares its receipts with the same table in process, field for field.

## What this port claims

`ports/python/dialect.json` states the language, the prefix, the run command, the parity command, the modules it implements, and the rule by which it skips a case. `test/dialect.test.mjs` checks the claim against reality: the skip set, the vocabulary count, the files, and the receipts.

A port that hardcodes a subset of the vocabulary reports a shorter count, and the manifest test says so. That is the point of reading `spec/refusals.json` at runtime instead of copying it.

## Next

`guides/run-php` is the same contract for a request-scoped host, and `reference/pipe-contract` is what a decision may say in any language.
