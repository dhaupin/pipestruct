# The pipestruct spec, version 1

One host, one profile. This document is normative for any implementation that runs pipes, in any language, and for anyone authoring a pipe pack.

**Revision history.** v1.0.0 freezes the decision vocabulary, the settle order and the receipt shape against the engine that ships in this repository. It adds no field and promises no behavior the harness cannot run today: every normative row below carries an **engine receipt**, a file and line where the engine enforces it, so "conforming to spec" and "what this one repository does" never blur.

**The engine-first rule.** Code first, spec formalizes after. Nothing schema-changing is hidden on the engine side, and nothing normative appears here before an engine holds it. Where a rule is promised but not yet enforced, section 10 says so by name rather than describing the intention as a fact.

## 1. Scope

This spec covers the part of a host that decides and settles: the entry module a pipe pack exports, the decision it returns, the order the frame applies it in, and the record the frame leaves.

It does not cover the manifest. The manifest is [packstruct](https://github.com/dhaupin/packstruct) SPEC section 2, frozen for v1, and a conforming pipestruct host loads packs that already conform to it. This page is the authoritative module-shape contract for the `pipe` profile that packstruct SPEC section 3 declares, which is why it lives here and not there: doc drift is worse than indirection, and the contract belongs with the engine that holds it.

The packstruct rows this host relies on, without restating them:

| packstruct row | how this host reads it |
|---|---|
| `schemaVersion: 1` | required, refused as `bad_manifest` |
| `name` matches its directory | required, refused as `bad_pack` |
| `entry` exists inside the pack dir | required, refused as `missing_entry` |
| `armedByKey` | the tier arming key, refused as `unarmed_rendering` |
| `requires` | the traveler permission the pack needs, refused as `not_granted` |

## 2. The entry module (the `pipe` profile)

An entry is an ES module with a default export carrying a `decide` function.

```js
export default {
  id: 'pipe-secret-scan',            // REQUIRED, kebab-case, equals the manifest name
  title: 'no credential in a payload', // OPTIONAL, one line
  decide: ({ event }) => ({ verdict: 'HELD', action: 'forward', reason: 'clean' }), // REQUIRED
  appliesTo: (event) => true,        // OPTIONAL, false means not consulted
  hooks: { beforeDecide: [], afterDecide: [], afterForward: [] }, // OPTIONAL, see section 8
}
```

| Field | Rule | Engine receipt |
|---|---|---|
| `id` | string, equals the manifest `name`; a mismatch is refused as `bad_pack` in process and `worker_mismatch` in the sandbox | `src/packs.mjs:25`, `src/worker.mjs:88` |
| `decide` | REQUIRED function; an entry without one is refused as `bad_manifest` before the first event | `src/packs.mjs:18-19` |
| `appliesTo` | OPTIONAL; false means the member is not consulted and forwards nothing | `src/worker-child.mjs:73`, `src/mash.mjs:44-45` |
| `hooks` | OPTIONAL, declared by export name and bound by the loader | `src/hooks.mjs`, `src/packs.mjs` |
| anything else | ignored. A pack owns its own fields; the frame assigns them no meaning | by construction |

`decide` receives the event, the instance state, the live budget and the clock. It never dials, never sleeps and never writes a receipt. That is the whole point of the profile: a pipe is testable against a fixed list of events because it has nothing to wait for.

## 3. The decision vocabulary

A decision is `{ verdict, action, reason, key?, extra? }`. The key is a non-empty string or absent. A key that is an empty string, a number, an object or a boolean is `bad_decision`, because the key is the merge group and a group nobody can name is not a group. A `merge` decision is also checked against the event class: `coalesce` needs `coalescible`, `squash` needs `squashable`, and the mismatch is `bad_decision` where the decision is made.

| verdict | meaning |
|---|---|
| `HELD` | the frame can vouch for the outcome |
| `SHAPED` | the frame changed the operation and can vouch for the shape |
| `LEAKED` | something crossed that should not have |
| `BOUNDED` | a limit stopped the operation, by name |
| `skipped` | not applicable. Not a verdict: it never colors a ledger |
| `unreadable` | the frame could not tell. Not a verdict: it never colors a ledger |

| action | rank | meaning |
|---|---|---|
| `forward` | 0 | send it |
| `degrade` | 1 | send it with the declared lesser effect |
| `merge` | 2 | hold it, and fold it with the others of its key |
| `defer` | 3 | hold it for a bounded time |
| `drop` | 4 | do not send it |

The ranks are the mash order: the strictest decision any member reached wins, so adding a pack to a mash can tighten a policy and never relax it.

| operation class | rule |
|---|---|
| `read` | never dropped, never coalesced |
| `squashable` | folds the whole group into one operation with an identical effect |
| `coalescible` | keeps the last write per key |
| `serial` | neither, and a `merge` of a serial event is refused as `bad_event` |

A verdict outside the six is refused as `unknown_verdict`; an action outside the five as `unknown_action`. The engine receipts are `src/contract.mjs:12` and `:25`, and the class list at `:28`.

The four drop outcomes (`hard`, `soft`, `slow`, `degrade`) are the pack author's vocabulary for *why* a drop happened, and they live in the `reason`. The engine does not parse them, and the spec does not pretend otherwise: a rule that is only in prose is a rule the engine does not have.

## 4. The settle order

This order is normative. A port that settles in a different order is a different product, even if every individual step matches.

| step | owner | receipt |
|---|---|---|
| 1. normalize the event | frame | `src/harness.mjs:175` |
| 2. `beforeDecide` hooks, pack then registry | frame | `src/harness.mjs:56-57` |
| 3. **decide** | **the extension** | `src/harness.mjs:58` |
| 4. `afterDecide` hooks, pack then registry | frame | `src/harness.mjs:59-60` |
| 5. plan the trace entry | frame | `src/harness.mjs:62` |
| 6. settle: merge, defer, forward, drop | frame | `src/harness.mjs:72-102` |
| 7. ask the pace, spend the budget, then send | frame | `src/harness.mjs:169-199` |
| 8. `afterForward` hooks | frame | `src/harness.mjs:160-161` |
| 9. write the receipt | frame | `src/harness.mjs:163-171` |

Two consequences worth stating as rules:

- **The trace entry is planned before the effect**, never assembled after the run. A record reconstructed at the end is a summary, and a summary is what you get when you could not afford a record (`src/trace.mjs:5-6`).
- **A budget that runs out defers with a named reason and never drops silently** (`src/harness.mjs:182-194`). A port that drops under budget pressure is not conforming, whatever its receipts say.
- **The pace is asked before the budget is spent** (`src/harness.mjs:169-180`). A call that never happens must not cost a call. An empty bucket defers with the reason `paced, no token`, and that deferral spends nothing.
- **An event key is a non-empty string or nothing, checked at the door it arrives by** (`src/harness.mjs:263`). A key is the merge group, and `""` is not "no key": an empty string passed `??` and made one group of every write that named it, so two unrelated writes folded into one forward. A number, an object or a boolean is refused for the same reason, and the port refuses them with the same code.
- **A budget reset names its subject value** (`src/budget.mjs`). A null value is not a wildcard; it used to clear every row, which refunded every quota behind one missing argument. A null reset is `bad_event`; `resetAll()` is the named whole-table clear a window boundary uses.
- **A sequence that is present is a whole number** (`src/harness.mjs`). An absent `seq` is zero, but `seq: "1"` or `1.5` is `bad_event` rather than a silent zero, because two malformed events shared one order position and the ordering audit read them as ordered.
- **A control file is a regular file, not a link.** A pack manifest, worker spec, traveler, agent definition, ledger and recipe manifest are read with `noFollow`; a symlink is `ELOOP` even when it resolves, and a dangling one is not "missing". `O_NOFOLLOW` is the atomic door where the platform exposes it, and an `lstat` precheck makes the same refusal where it does not, with the residual race named rather than a rule that silently does nothing. Events and traces may still be named through a link, because they are data the caller chose.
- **A record path is checked with `lstat` before the run.** A symlink to a regular file, and a dangling symlink, are refused before the first event, because the write door does not follow a link and the record must be placeable before its effect. A worker timeout is positive, because zero disables the deadline. A cache flight's 304 is validated against the flight's entry, not the joining caller's local etag.
- **A pace token is not spent by a call the budget refuses.** The frame checks the budget before it takes a token, returns a token when a spend races the preflight, and the bucket's `release` cannot grow it past capacity. A transport that throws is `transport_failed`, never a bare stack. A file write opens with `O_NOFOLLOW` and truncates only after `fstat` has said the descriptor is a regular file.
- **A record list is read by index, not through a hole-skipping iterator.** A trace's entries list and a fan-out's attempts list are copied and every index checked, so a sparse list is `trace_missing` or `bad_usage` rather than an undefined entry in the loop or a null attempt in the body.
- **A worker event list is copied before it is read.** A list whose length, index or membership trap throws is `bad_event`, not a stack out of the door that exists to refuse, and a hole is refused before the child is spawned.
- **A transport response is an object with a status from 100 to 599, and headers are an object or null.** The read and write doors both check it before backoff or the receipt sees it, so a transport that returns nothing, a bare value or `{ status: '200' }` is `bad_event` rather than a sent call with no usable reply.
- **A cache flight carries the entry it started with, and only `run` is async.** The loader receives the entry the key held when the flight was registered, so an eviction between the call and the first await cannot hand it a different body. `get`, `set` and `key` are synchronous; a thenable returned by any of them is `bad_event`, and its rejection is disowned rather than left as an unhandled promise.
- **A lock is owned by a token, and a cache flight is registered before it runs.** A ledger lock carries a pid and a random token; a holder whose lock was broken and reacquired leaves the new lock alone. A conditional read that joins an in-flight request uses the cached body the flight's etag validated, not the body this caller read before joining. A transport request is checked at the transport door for its method, path and headers.
- **A planned operation names its method, its path and its sequence.** `planWrites` refuses a missing or non-string method or path, a control character in either, a sequence that is not a whole number, and a classifier answer whose key, weight, abort, weighed or subject is not its shape. A keyless coalescible event is its own group, named by its id.
- **A lever reads each event once** (`src/levers.mjs`). A squash and a coalesce copy their inputs before they compare them, so a stateful class or key getter cannot pass the class check and name a different group. A pace and a deferral copy the event before adding a schedule field. A squash id is a non-empty string or nothing.
- **The frame never sleeps and never retries.** It defers, by name, and leaves retry, timeout and circuit breaking to the transport, which is the caller's code.

Merges flush after the event list, in insertion order of their keys, one settle per key (`src/harness.mjs:109-127`).

**The reasons the frame itself writes are fixed strings**, because a port that names a deferral differently produces a receipt nobody can diff against this one:

| frame decision | verdict | action | reason | `extra.maxAgeMs` |
|---|---|---|---|---|
| the budget is spent | `BOUNDED` | `defer` | `budget exhausted, deferred` | 60000 |
| the pace has no token | `BOUNDED` | `defer` | `paced, no token` | 30000 |
| a coalesced key flushes | `SHAPED` | `forward` | `coalesced <n> writes of <key>` | - |
| a squashed key flushes | `SHAPED` | `forward` | `squashed <n> writes of <key>` | - |

A pack's own reasons are its own words, and the frame never rewrites them. Only the four rows above are the frame's, and a port reproduces them byte for byte or it is a different product.

## 5. Refusals

`spec/refusals.json` is the one address for the vocabulary. It is the normative list, and a port that invents a code the file does not carry is not conforming.

| rule | receipt |
|---|---|
| a code must be registered before it can be thrown; an unregistered one becomes `unregistered_code` | `src/refusals.mjs:11-24` |
| the wire code is the file's `prefix` and the key, so a caller sees `pipestruct_tier_widened` while the engine throws `tier_widened` | `src/refusals.mjs:7`, `:17`, `:27` |
| the list ships with the package | `package.json` `files` |
| a port may choose its own prefix, and must keep the key | this section |
| a port may add codes, and must add them to the file | this section |

65 codes at v1.0.0. `scripts/check-refusals.cjs` fails the docs gate when a page names a code the file does not carry, in either form, so a paraphrase cannot survive a pull request.

## 6. The record

See `spec/trace.md` for the trace record, the postures and the tiers. The receipt is the per-decision line and is frozen here. It carries ten fields, and the count is stated because it was miscounted as nine in two places until a port implemented it from the list rather than the number: `pipe`, `event`, `key`, `class`, `attribution`, `verdict`, `action`, `reason`, `outcome`, `at`.

```json
{ "pipe": "pipe-secret-scan", "event": "e1", "key": "k", "class": "serial",
  "attribution": { "consumer": "tenant-a", "capability": "pipe:pipe-secret-scan", "budget": 20, "remaining": 19 },
  "verdict": "HELD", "action": "forward", "reason": "clean",
  "outcome": "virtual", "at": 0 }
```

`src/contract.mjs:54`. `outcome` is the rendering name, or null when nothing was sent. `at` is the frame's clock, not wall time.

`attribution` is normative: it names the consumer, the capability and the budget line, and `audit` treats a forward without it as a LEAKED finding (`src/trace.mjs:96-105`). The consumer is the traveler when a fabric is in play and the pipe itself when the pipe is the caller. A receipt that names nobody is a receipt nobody can bill or bound, so the block is always present rather than optional.

## 7. Mashes

A mash is several packs over one event stream. Four rules, all enforced:

| rule | receipt |
|---|---|
| the strictest member decision wins | `src/mash.mjs:44-52` |
| the order of the members cannot change the answer | `src/mash.mjs` (test: `test/mash.test.mjs`) |
| a refusal in any member stops the mash, with that member's code | `src/mash.mjs:46` (uncaught) |
| a mash is granted by its members, not by an id of its own | `src/harness.mjs:32-38` |

The last rule is the important one: composition adds no authority, so a mash cannot hide a pack the registry never approved inside one it did.

## 8. Hooks

A pack may carry `beforeDecide`, `afterDecide` and `afterForward`, declared by export name in the manifest and bound by the loader. A hook may observe, and may not change a decision that was already made. A hook that throws is swallowed so the original refusal is what a caller sees (`src/harness.mjs:126-135`).

## 9. What a port must implement

A port is conforming when it can do these five things, and the conformance cases in `spec/conformance/cases/` are how it proves it:

1. load a pack that conforms to packstruct v1, and refuse a manifest that does not, with the code the file names,
2. return a decision in the vocabulary, and refuse one outside it,
3. settle in the order in section 4, including the merge flush and the budget defer,
4. write a receipt with the ten fields in section 6, and a trace with the `trace: 1` marker,
5. refuse with the registered code, not a paraphrase of it.

Each case is a JSON document with a `given`, a list of `events` and an `expect`. `test/conformance.test.mjs` runs every case against this engine, so the cases are a fact about the implementation rather than an aspiration about a future one.

**A port states its coverage as data.** Each port ships `ports/<language>/dialect.json` (`dialect: 1`) naming the language, an id in that family (`python.reference`), the prefix it renders, the address of the vocabulary, the argv that runs its own suite, the modules it implements, the modules it does not, and a **rule** describing which cases it skips together with the reason. `test/dialect.test.mjs` computes the predicted skip set from the rule and fails when the port's report disagrees with it, when a claimed module has no file, when the id does not start with the language, or when the port carries a vocabulary the file does not. A skip is therefore a limitation the suite can see, not a silence.

**A port's vocabulary is a claim, checked.** The report carries `vocabulary`: the source file, the number of codes, whether any code is unregistered, and a probe proving that a code the file does not carry comes back as `unregistered_code` rather than travelling to a caller as an invention. A port that hardcoded a subset reports a shorter count, and the dialect test compares it with the file.

**A case may name its pack as a table** (`src/table.mjs`, and `spec/conformance/cases/table-pack-is-language-neutral.json`). A rule names fields of the event and a primitive for each, and a rule whose fields all equal the event's is the rule that answers:

```json
{ "given": { "pack": { "id": "table-demo", "rules": [
  { "when": { "class": "coalescible" }, "then": { "verdict": "HELD", "action": "merge", "reason": "coalescible writes merge" } }
] } } }
```

The form exists because a case that names a JavaScript module can only be run by an engine that imports JavaScript, and a contract proven by one language describes that language. A table is small enough to reproduce exactly, so the same case file is a fair test of a second implementation. Four rules make it unambiguous: matching is equality on primitives and nothing else, and a `when` is a non-empty map of field to primitive (a richer predicate would be a language, and a language is what a port gets wrong; an array or an empty map would match every event and shadow the required fallback, so each is refused at load), a rule carries exactly one of `then` or `refuse` and a `refuse` is a non-empty code (an empty one is a rule that neither answers nor refuses, and it is refused at load rather than at the first event that reaches it), a table **carries a `fallback`** for the events no rule matches, and a table without one is refused as `bad_manifest` rather than defaulting to `forward`. The fallback is required because a default would be the engine's policy and not the author's: a table that says nothing about the events it has no rule for forwards everything it forgot, and the receipt would carry the engine's words instead of the author's. One line per table buys a default somebody chose, and `{"verdict":"LEAKED","action":"drop","reason":"no rule for this event"}` is as available as a forward. A table's `decide` called with no event is `bad_event`, because the decision is about an event and a table has nothing to say about nothing. A refusal rule names the event in its detail, and an event id that is not a string is named through the same safe formatter, so a `Symbol` id is the rule's refusal rather than a `TypeError` out of the detail.

## 10. What v1 does not cover, and says so

| gap | consequence | where it is tracked |
|---|---|---|
| a transport in the package | the `http` and `forge` renderings refuse with `unimplemented_transport`; the caller supplies the function | `src/renderings.mjs:10` |
| travelers that survive a process | a traveler **document** (`src/traveler.mjs`, `traveler: 1`) makes the same label in every process that opens it, a revoked document refuses at load, and a guard (`watchTraveler`) re-reads it mid-run so revocation stops the next decision rather than the next restart. The residual gaps are the guard's interval, which is authority held for up to `intervalMs` after the file changed, and `stop(id)`, which is local to one process and does not edit the document | `labs/TASKS.md` |
| a second implementation | `ports/python/` runs every table case (section 9) and is held to receipt parity by `test/port.test.mjs`. It covers the decision vocabulary, the settle order, the receipt, the trace, the refusal file, table packs, the renderings that do not dial, the durable budget, and the hook points with their capabilities and their no-rewrite rule. It does not cover mashes, the worker boundary, or the fabric, so "a second implementation" is a claim about the contract and not about the whole product | `labs/TASKS.md` |
| attribution across processes | the consumer is the traveler's id, and a traveler document makes that id the same in every process. The spend is durable too (`src/ledger.mjs`), so both halves of a receipt's attribution - who and how much - survive a restart. The remaining gap is revocation, above | `labs/TASKS.md` |

A spec that hides these would be a spec nobody could conform to, because it would describe a product that does not exist. The engine-first rule cuts both ways: what is not enforced is not normative.
