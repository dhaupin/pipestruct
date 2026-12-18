---
title: "A run, end to end"
description: "One shipped pack, four events, and the receipts it produced. Not a markdown format and not a family product: a write coalescer in front of a forge, with the numbers a run actually printed."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 10
permalink: /reference/worked-example
layout: default
version: 0.1.0
---

# A run, end to end

The worked example is a pack that has nothing to do with documents: `pipe-write-coalesce`, which folds repeated writes to the same path into one, and lets a force push through alone. Every number below is from a real run of the shipped pack.

## The pack

```js
export default {
  id: 'pipe-write-coalesce',
  title: 'write coalesce',
  properties: [1, 2, 5],

  appliesTo(event) {
    return event.class === OP_CLASS.COALESCIBLE;
  },

  decide({ event }) {
    if (event.class !== OP_CLASS.COALESCIBLE) {
      refuse('bad_event', `${event.id} is ${event.class}, not coalescible`);
    }

    if (event.payload?.force === true) {
      return decision({
        verdict: VERDICT.HELD,
        action: ACTION.FORWARD,
        reason: 'force push, exempt from coalescing',
        key: event.key,
      });
    }

    return decision({
      verdict: VERDICT.SHAPED,
      action: ACTION.MERGE,
      reason: 'queued for last write wins on the key',
      key: event.key,
      extra: { mergeMode: 'coalesce' },
    });
  },
};
```

That is the whole policy, and the frame does the rest. It does not send, it does not sleep, and it does not decide whether the quota allows the send.

## The events

```json
[
  { "id": "e1", "key": "src/a.js", "class": "coalescible", "seq": 0, "payload": { "body": "v1" } },
  { "id": "e2", "key": "src/a.js", "class": "coalescible", "seq": 1, "payload": { "body": "v2" } },
  { "id": "e3", "key": "src/a.js", "class": "coalescible", "seq": 2, "payload": { "body": "v3" } },
  { "id": "e4", "key": "src/b.js", "class": "coalescible", "seq": 3, "payload": { "body": "x", "force": true } }
]
```

## The run

```console
$ pipestruct run --pack packs/public/pipe-write-coalesce --events events.json --tier private --budget 2
```

| at | event | action | verdict | reason | outcome | budget left |
|---|---|---|---|---|---|---|
| 0 | e1 | merge | SHAPED | queued for last write wins on the key | - | 2 |
| 1 | e2 | merge | SHAPED | queued for last write wins on the key | - | 2 |
| 2 | e3 | merge | SHAPED | queued for last write wins on the key | - | 2 |
| 3 | e4 | forward | HELD | force push, exempt from coalescing | virtual | 1 |
| 4 | e3 | forward | SHAPED | coalesced 3 writes of src/a.js | virtual | 0 |

Four events in, **two calls out**. The three writes to `src/a.js` cost one call between them, and the force push costs its own because a non-fast-forward can leave an intermediate commit pinned by an open pull request, so the pack never coalesces across one.

The last row is the flush. It arrives after the event list, carries the last write of the key (`e3`, `v3`), and names how many writes it absorbed. The earlier two are in the record as superseded, not as sent.

## Anatomy of one receipt

```json
{ "pipe": "pipe-write-coalesce", "event": "e4", "key": "src/b.js", "class": "coalescible",
  "attribution": { "consumer": "pipe-write-coalesce", "capability": "pipe:pipe-write-coalesce",
                   "budget": 2, "remaining": 1 },
  "verdict": "HELD", "action": "forward", "reason": "force push, exempt from coalescing",
  "outcome": "virtual", "at": 3 }
```

- `attribution` names who spent the call and out of which line. Here the pipe is its own consumer, because the CLI is the caller; with a traveler document it is the tenant, and the same document makes the same tenant in the next process.
- `verdict` and `action` are the pack's, in the frame's vocabulary. `HELD` means the frame can vouch for the outcome, `SHAPED` means it changed the operation and can vouch for the shape.
- `outcome` is the rendering that took it, or `null` when nothing was sent. A merge receipt has `null` because a merge is a decision, not a send.
- `at` is the frame's clock, not wall time, so a replay produces the same numbers.

## When the quota runs out

The same events with `--budget 1`:

| at | event | action | verdict | reason | outcome | budget left |
|---|---|---|---|---|---|---|
| 0 | e1 | merge | SHAPED | queued for last write wins on the key | - | 1 |
| 1 | e2 | merge | SHAPED | queued for last write wins on the key | - | 1 |
| 2 | e3 | merge | SHAPED | queued for last write wins on the key | - | 1 |
| 3 | e4 | forward | HELD | force push, exempt from coalescing | virtual | 0 |
| 4 | e3 | defer | BOUNDED | budget exhausted, deferred | - | 0 |

The force push spent the last call, so the coalesced write did not go. It was **deferred by name, with an expiry, and queued**:

```json
{ "id": "e3", "key": "src/a.js", "class": "coalescible", "seq": 2, "payload": { "body": "v3" },
  "deferredAt": 4, "expiresAt": 60004 }
```

That is the rule the frame will not bend: a budget that runs out defers, and never drops silently. An event that ages out of the queue is a finding, not a deletion. And the budget can be made to outlive the process with `--ledger`, so a restart cannot refund it.

## What did not happen

- **No socket.** The `virtual` rendering recorded the call. A dialing rendering refuses on `staging` and needs an injected transport, so the pack never had one to open.
- **No sleep and no retry.** The frame deferred and stopped there. Retry, timeout and circuit breaking belong to the transport, which is the caller's code.
- **No receipt assembled after the run.** Each plan entry was written before its effect, so the trace is a record rather than a summary of one.

## The same pack in another language

This pack is JavaScript, so only a JavaScript engine can run it. A case file that has to travel names its pack as **data** instead: a table of rules, matched by equality on event fields. That is the form `spec/conformance/cases/` uses for the portable cases, and it is how the Python port runs the same files. See [the spec, section 9](https://github.com/dhaupin/pipestruct/blob/main/spec/SPEC.md).
