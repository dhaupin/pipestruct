---
title: "Records: a trace is a receipt"
description: "A trace already says what happened, in order, with a hash of itself. A .this record says the same thing in a shape another tree can carry, so a run can be checked offline by a tool that never heard of pipestruct."
author: "Creadev.org"
lang: "en"
date: 2026-12-19
last_modified_at: 2026-12-19
nav_order: 13
permalink: /reference/records
layout: default
version: 0.4.0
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

`assertRecord` is the gate: it refuses a bad id, a missing field, an extra field, an undated record and an empty `meta`. `test/records.test.mjs` is the proof.

## What maps, and what does not

| pipestruct | `.this` | state |
| --- | --- | --- |
| four tiers: `local`, `private`, `staging`, `public` | four states of the same four names | the same claim about who may read it |
| the write-ahead trace | a `receipt` record | shipped: `pipestruct receipt` |
| the registry's grants and travelers | a `grant` record | a mapping, not code |
| a `before` stage that refuses | an `escalation` that expires at use | a mapping, not code |
| what produced an artifact | `origin` and `recipe` records | not emitted yet |

The first row is the one worth noticing: the tier ladder was not designed against `.this`, and it landed on the same four words, in the same order of exposure. That is not a coincidence - both are answers to "who may read this", and there are only so many honest answers.

The last row is the gap. pipestruct knows what made a trace (`pipe`, `tier`, `mode`, and the pack's manifest) but does not emit an `origin` record, so a tree can prove *that* a run happened and not *what built it*. That is the next record, not this one.
