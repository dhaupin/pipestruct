---
title: "Run it on Node"
description: "The reference implementation: a pack is a directory, the harness settles every event, and the CLI runs, replays and audits. Node 20 or newer, no dependencies."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-21
nav_order: 12
permalink: guides/run-node
layout: default
version: 1.0.0
---
# Run it on Node

The engine is the reference implementation, so on Node there is nothing to port and nothing to translate. Node 20 or newer, no runtime dependencies.

## Try the shipped packs

If you installed the package, its packs live beside it; if you cloned this repository, they are in `./packs/public`. Name the tree once:

```bash
npx pipestruct version

PACKS="$(npm root)/pipestruct/packs/public"   # an installed package
# PACKS=./packs/public                         # a clone of this repository
```

Then run the coalescer over two writes and check the manifests:

```bash
cat > events.json <<'JSON'
[{"id":"e1","key":"cart","class":"coalescible","seq":0,"payload":{"v":1}},
 {"id":"e2","key":"cart","class":"coalescible","seq":1,"payload":{"v":2}}]
JSON

npx pipestruct run --pack "$PACKS/pipe-write-coalesce" --events ./events.json
npx pipestruct lint "$PACKS"
```

`run` prints a receipt for every event plus the trace. The two writes merge, and one flush forwards the last write:

| event | action | verdict | reason |
| --- | --- | --- | --- |
| e1 | merge | SHAPED | queued for last write wins on the key |
| e2 | merge | SHAPED | queued for last write wins on the key |
| e2 | forward | SHAPED | coalesced 2 writes of cart |

## A pack is a directory

`pack.json` names the entry, and the entry decides. A pack needs two files; a `README.md` that states the rule is the convention.

```json
{
  "schemaVersion": 1,
  "name": "pipe-hello",
  "description": "Forwards a read and says why.",
  "version": "0.1.0",
  "entry": "index.mjs"
}
```

```javascript
import { ACTION, VERDICT, decision } from 'pipestruct/contract';

export default {
  id: 'pipe-hello',
  title: 'hello',
  properties: [1],
  appliesTo(event) {
    return event.class === 'read';
  },
  decide() {
    return decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'a read, nothing to coalesce' });
  },
};
```

The entry is an ES module. Name it `.mjs` unless the nearest `package.json` sets `"type": "module"`, or Node reads the file as CommonJS and the import fails. The loader refuses that case with `bad_manifest` and names the fix.

A pack imports only `pipestruct/contract` and `pipestruct/refusals`; the surface gate refuses anything else before the module is imported. A pack returns a decision and never performs one. The harness plans the trace entry, applies the decision, then settles, so the trace is never behind the effect.

## The verbs

| verb | what it answers |
|---|---|
| `run --pack <dir> --events <file>` | what would happen to these events |
| `replay --trace <file> --pack <dir>` | would the same decisions come out again |
| `audit --trace <file>` | were the decisions legal, read offline |
| `lint <packs-dir>` | is this manifest shaped the way packstruct says |
| `packs <packs-dir>` | what is installed and what each one applies to |
| `stage <lifecycle> <phase>` | what a stage is allowed to do |
| `refusals` | the vocabulary, from `spec/refusals.json` |

Exit codes are part of the contract: `0` a decision was held, `1` a finding, `2` a refusal, `70` an engine error. The last one is a bug in pipestruct itself - the stack is printed and no caller should read it as a decision. A file you name that cannot be read, parsed, or written refuses with the code its verb owns (`bad_event`, `trace_missing`, `bad_manifest`, `bad_usage`), so `--events typo.json` is a refusal and never an exit 1 that passes for a finding.

## Tiers, budgets and the ledger

A staging run cannot dial. Asking for `http` or `forge` at `--tier staging` refuses with `staging_dials`, and asking for either without an arming key refuses with `unarmed_rendering`. That pairing is the tier's reason to exist, so it is checked before anything else.

`--budget 100` is the frame's own quota for the run. `--ledger <file>` makes it survive the process, which is what an operator arms when a quota has to mean something across restarts. A ledger that cannot be read refuses with `ledger_corrupt` rather than starting at zero, and a spend that is not a positive whole number of calls refuses with `bad_spend` rather than writing a count the next read would call corrupt.

## When it refuses

A refusal carries a code from `spec/refusals.json` and a detail, never an invented name. Catch it and report the code:

```javascript
import { PipeRefusal } from './src/refusals.mjs';

try {
  await verbs.run({ packDir, eventsPath });
} catch (error) {
  if (error instanceof PipeRefusal) {
    console.error(error.code, error.detail);
  }
  throw error;
}
```

## What the package exports

The named subpaths are the surface: `pipestruct` for the frame, and one entry each for `contract`, `refusals`, `levers`, `budget`, `harness`, `agent`, `classify` and `stages`, plus `classifiers/*`, `schemas/*`, `adapters/*` and the connector's gate. Everything else in `src/` is reachable through the `pipestruct/src/<name>` wildcard, which is the escape hatch for a module the named list does not cover.

One path is deliberately not exported: `pipestruct/src/worker-child`. That file is a program, not a module. It reads stdin for its first message and never returns, so importing it hangs the importer instead of failing, which is worse than a refusal because it looks like a slow build. The frame spawns it by path, so nothing needs the specifier.

## Next

[Writing a pack](/pipestruct/reference/writing-a-pack) is the shape of a real one, [the pipe contract](/pipestruct/reference/pipe-contract) is what a decision may say, and [Recipes](/pipestruct/recipes) is the same frame applied to eight tasks. [Run it in Python](/pipestruct/guides/run-python) and [Run it in PHP](/pipestruct/guides/run-php) are the same contract in other languages.
