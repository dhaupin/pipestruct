---
title: "Records: a trace is a receipt"
description: "A trace already says what happened, in order, with a hash of itself. A .this record says the same thing in a shape another tree can carry, so a run can be checked offline by a tool that never heard of pipestruct."
author: "Creadev.org"
lang: "en"
date: 2026-12-19
last_modified_at: 2026-12-19
nav_order: 13
permalink: reference/records
layout: default
version: 0.9.0
---

# Records: a trace is a receipt

A run writes a trace before the effect, never after it. That trace is the record of what happened. [`dhaupin/.this`](https://github.com/dhaupin/.this) has a name for that shape - a **record** - and the two agree closely enough that a trace can be carried into a `.this` tree without a translation layer and without a server.

## The shape, and why it is closed

A `.this` record is seven required fields and one optional list:

```json
{
  "id": "sha256:<hash of the body>:receipt",
  "kind": "receipt",
  "subject": "pipe-write-coalesce",
  "producer": "pipestruct",
  "at": "2026-12-19T03:00:00.000Z",
  "payload": { "sha256": "<the same hash>", "mediaType": "application/json",
               "location": "private/receipts/run.json" },
  "meta": { "action": "forward", "moved": "<the same hash>", "by": "dhaupin" }
}
```

The shape is closed at every level: an extra key is a refusal, not a note. That is deliberate on both sides. A record carrying a field nobody reads is a field that drifts, and the whole point of a record is that a third party can check it without asking you what it meant.

## Turning a trace into one

```bash
pipestruct run --pack packs/public/pipe-write-coalesce --events burst.json --tier staging
pipestruct receipt trace.json --by dhaupin --location private/receipts/run.json --out receipt.json
```

The verb does the translation and nothing else: no clock beyond the one stamp, no dial, no state. The body **is** the trace, so:

- `payload.sha256` is the hash of the trace file's bytes, and `id` names the same hash;
- `payload.location` is where you say the body lives in the tree;
- `meta.moved` is the same hash, because what moved is the run this record points at;
- `meta.action` is the **most severe** thing the run did, not the most frequent. A run that forwarded nine events and dropped one is a `drop`, because a receipt that says `forward` for a run that dropped an event is a receipt that lies. The order is `drop`, `defer`, `degrade`, `merge`, `forward`.
- A forward that settled as a deferral counts as a `defer`, because the call did not happen. Pacing and the budget defer by name, and the settle entry carries `deferred: true`; a run whose only forwards deferred is a deferral, whatever the plans read.

`assertRecord` is the gate: it refuses a bad id, a missing field, an extra field, an undated record and an empty `meta`. `test/records.test.mjs` is the proof.

## What maps, and what does not

| pipestruct | `.this` | state |
| --- | --- | --- |
| four tiers: `local`, `private`, `staging`, `public` | four states of the same four names | the same claim about who may read it |
| the write-ahead trace | a `receipt` record | shipped: `pipestruct receipt` |
| the registry's grants and travelers | a `grant` record | a mapping, not code |
| a `before` stage that refuses | an `escalation` that expires at use | a mapping, not code |
| what produced an artifact | `origin` and `recipe` records | shipped: `pipestruct receipt --pack` |

The first row is the one worth noticing: the tier ladder was not designed against `.this`, and it landed on the same four words, in the same order of exposure. That is not a coincidence - both are answers to "who may read this", and there are only so many honest answers.

The last row used to be the gap. A tree could prove *that* a run happened and not *what built it*; `--pack` closes it with two more records about the same body.

## One body, three claims

`pipestruct receipt trace.json --pack packs/public/pipe-write-coalesce --events events.json` emits all three, and the receipt refs the other two:

```json
{
  "id": "sha256:188f24c8…:receipt",
  "kind": "receipt",
  "refs": [
    { "rel": "origin", "id": "sha256:188f24c8…:origin" },
    { "rel": "recipe", "id": "sha256:9b32f3e4…:recipe" }
  ]
}
```

| kind | body | what it claims |
| --- | --- | --- |
| `receipt` | the trace | this happened, and the most severe thing it did was `merge` |
| `origin` | the trace | it was forged by `pipestruct 0.9.0` from these inputs, through this recipe |
| `recipe` | `pack.json` | a forge reading this manifest at this version can make the same run again |

The `origin` is the only record whose `meta` is objects rather than strings, because it is the only one that names other things:

```json
{
  "forge": { "name": "pipestruct", "version": "0.9.0" },
  "recipe": { "id": "sha256:9b32f3e4…:recipe", "kind": "recipe", "version": "0.9.0" },
  "inputs": { "events": { "sha256": "78b3343b…", "location": "events.json" } },
  "outputs": { "trace": { "sha256": "188f24c8…", "location": "trace.json" }, "planned": 2, "by": "dhaupin" }
}
```

The trace is an **output** and never an input: an origin that listed it in both would describe a run that consumed itself. Without `--pack` there is no forging to claim, so a run is still a receipt and the verb returns one record - which is the honest answer, because a receipt without a recipe is evidence, not a repeatable build.

`assertRecord` dispatches on `kind`: the three meta shapes are closed tables, and a kind with no table here is refused by name rather than accepted on trust.

## This tree's own `.this`

A record is only half the contract. `.this` also names where records live and who may read them, so this repo carries the container it asks a consumer to carry: `.this/this.json` declares spec `3.0.0`, the four states, and the three kinds this engine emits, each pointing at [`schemas/record.json`](https://github.com/dhaupin/pipestruct/blob/staging/schemas/record.json). `.this/private/` holds the three documents the spec expects a tree to carry about itself: `identity.md`, `guidance.md` (a pointer to `AGENTS.md`, which stays the long form) and `scope.md`.

Two readers of one vocabulary, so a test keeps them honest: `test/record-schema.test.mjs` refuses a schema that admits a kind `assertRecord` does not know, a `meta` block whose keys disagree with `META_KEYS`, or a manifest that names a kind with no schema on disk. The schema is not a second implementation of the validator - it is the same tables, published for tools that will never run this code.

What is still a mapping, not code: a `grant` record for the registry's grants and travelers, and an `escalation` for a `before` stage that refuses. Neither is emitted today, so neither is declared in the manifest. A kind declared before it is emitted is a promise the engine does not keep.
