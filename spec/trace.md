# The trace record, the postures and the tiers

Normative companion to `spec/SPEC.md` section 6. Every row carries an engine receipt, a file and line where the engine holds it, so this page cannot drift ahead of the code.

## 1. The marker

```json
{ "schema": "trace: 1", "pipe": "...", "tier": "...", "mode": "...", "budget": 100, "entries": [] }
```

`schema` is the marker and it is checked on the way in: a document without it is refused as `trace_missing` (`src/trace.mjs:4`, `:36-48`).

The marker is not the shape. A document that carries `trace: 1` and no `entries` list, or an `entries` list whose members are not objects, is refused as `trace_missing` too, naming the field (`src/trace.mjs:40-47`). Every reader of a trace - `audit`, `replay`, `receipt` - walks `entries`, so a document that cannot be walked is not a trace, and the caller named the file. It used to reach `audit` as a `TypeError` out of `.filter` and the CLI reported exit 70, an engine bug, when the file was the bug.

The trace also names its pipe, and that name is the subject of the receipt and the origin. A document whose `pipe` is absent, empty or not a string is `trace_missing` at the same door, because `String()` would turn `7` into `"7"` and a receipt would name a pipe nobody wrote.

The marker exists because **a replay that disagrees with its record is the failure mode worth naming.** A trace without a version cannot be told apart from a trace of a different shape, and the reader would then be comparing two different questions and calling it a bug.

## 2. The entries

Two phases, and they are written in the order they happened:

| phase | when | fields |
|---|---|---|
| `plan` | before the effect, for every event | `event`, `key`, `class`, `seq`, `action`, `verdict`, `reason`, `attribution` |
| `settle` | after the effect, once per sent or dropped event | `event`, `outcome` |

Receipts: `src/harness.mjs:63-71` plans, `src/harness.mjs:76-102` settles. The order is the invariant: a `settle` never appears before the `plan` of the same event, because the plan is written before the effect and never assembled afterwards (`src/trace.mjs:5-8`). A `settle` whose event has no `plan` is an effect nobody decided, and `audit` reports it as a property 1 finding rather than ignoring it, except the synthesized `squash:` event that closes a merge group under a matching merge plan.

The `attribution` block is what makes an offline audit possible: consumer, capability, budget line and what remained. A forward without one is a LEAKED finding, so a port that omits the block cannot pass `audit` even if every decision it recorded was correct.

A plan with no `key` has no per-key order, so `audit` skips the last-write-wins and ordering properties for it. A plan also carries an `event` that is a non-empty string and a `class` from the four operation classes; a settle carries the event name. Without them, `audit` cannot map an effect to its decision or tell whether a write was coalescible, and it used to skip the checks instead. A plan carries a `seq`, and it is required. `orderPerKey` refuses an event with no sequence, and `audit` now refuses a trace whose plan omits one rather than skipping the ordering check, because a plan the check cannot compare is a trace that reports itself ordered without evidence.

A deferred plan has no effect to settle, so `audit` exempts it from the settle requirement the same way it exempts a merge, which settles through its flush. A drop, a defer, and a forward that settled as a deferral are not later writes for the last-write-wins property, so they do not make an earlier forwarded value stale. A `plan` entry exists even for an event that is dropped or deferred. A trace with fewer plans than events is a trace that lost one, and that is a `LEAKED` finding rather than a gap.

## 3. The three postures

| posture | what it does | what it may touch | engine |
|---|---|---|---|
| `live` | decide and settle for real | the rendering it is armed for | `mode` defaults to `live` (`src/harness.mjs:23`) |
| `simulate` | decide and settle against the virtual rendering, so the decisions are real and the effect is recorded | nothing that dials | `pipestruct replay` writes `simulate` (`src/verbs.mjs`) |
| `audit` | read a record offline and ask whether the decisions were legal | the file, never a rendering | `src/trace.mjs:39` |

The posture is carried in the record, so a reader never has to guess which of the three produced it. Before v1.0.0 a replay wrote `live` into its own trace, which was a small lie in the one field whose job is to prevent one; it writes `simulate` now.

**A posture never widens.** `audit` does not dial, `simulate` does not dial, and neither becomes `live` by being asked twice. The refusal is a refusal, not a downgrade (`src/renderings.mjs:10`).

## 4. The four tiers

| tier | publishes | may dial | rank |
|---|---|---|---|
| `local` | no | yes | 0 |
| `private` | no | yes | 1 |
| `staging` | yes | **no** | 2 |
| `public` | yes | yes | 2 |

Receipts: `src/tiers.mjs:3-10` for the set, `:14` for the rank, `:35-40` for the staging rule.

`staging` is the tier where the transparency promise and the safety invariant are the same fact: its receipts are publishable by construction, and nothing in it dials. A local write is fine there; a call to a forge is not, and it refuses as `staging_dials`.

## 5. A tier never widens silently

```js
widen('local', 'public')                 // refuse('tier_widened')
widen('local', 'public', { granted: true }) // allowed
```

`src/tiers.mjs:23-31`. Widening is a reviewed act, the same way a mount moves between tiers, and the refusal names both ends so the reviewer can see what was asked for.

Narrowing is always allowed, because narrowing cannot leak.

## 6. What an audit is allowed to conclude

`audit` reads a record and answers one question: were the decisions legal? It checks the marker, and it checks each planned decision against the vocabulary. It does not check whether the run was honest, because a record cannot prove its own provenance.

That limit is the reason the frame writes the plan before the effect instead of summarising at the end. The record is evidence about the decisions, not proof about the effects, and a spec that claimed otherwise would be selling a receipt it cannot issue.
