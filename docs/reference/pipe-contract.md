---
title: "The pipe contract"
description: "What a pipe is, what a pack declares, and what a receipt has to say. The normative shape for SPEC v1 pipes."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-21
permalink: reference/pipe-contract
layout: default
version: 1.1.1
---

# The pipe contract

A pipe is a declared channel between point A and point B. The channel carries the policy, so a caller states intent once and the pipe decides how the call reaches the wire.

This page is the normative shape. The harness in `src/` implements it, and the four shipped packs are worked examples.

## The four roles

| Role | What it means | What it is not |
| --- | --- | --- |
| proxy | A call-level intermediary that decides per call | A wire interceptor or a TLS terminator |
| tunnel | Identity delegation, so the caller's key stays home | An encrypted overlay |
| routing | Path selection across adapters and renderings | Load balancing by latency |
| firewall | Outbound policy over destination and class | An inbound edge filter |

The roles compose in a fixed order. Custodian first, because identity is decided before anything else. Then router, then firewall, then gate. A decision made before the custodian is a decision made about the wrong caller.

## The pack manifest

Every pack directory holds a `pack.json` that satisfies SPEC v1.

```json
{
  "schemaVersion": 1,
  "name": "pipe-write-coalesce",
  "description": "One sentence that says what the pipe does and why it exists.",
  "version": "0.1.0",
  "entry": "index.js"
}
```

The name must be kebab case and must match the directory. The entry must exist and must be a string: there is no `index.js` default, because a default is a second opinion about a manifest the lint already refuses. Two packs may not claim one id. `pipestruct lint <tree>` enforces all four rules, walks a tiered tree, and exits non-zero on any refusal, and the loader and the sandboxed runner refuse the same manifest rather than reading it more generously. A pack that decides through `worker.json` is held to that manifest door too: a `pack.json` that is `null` or carries no name is `pipestruct_bad_manifest`, not a `TypeError` out of the run. `run` and `replay` read that name through one helper, so a `null` manifest is refused on the replay path as well.

The entry is an ES module in the default pack. Inside a package whose `package.json` does not set `"type": "module"`, name it `.mjs` so Node loads it as one; the loader refuses the CommonJS case with `bad_manifest` and names the fix. A worker pack names a host-native program instead: the entry is still required, relative, contained and a regular file, `packstruct lint` reports `entry-foreign`, and the runner executes it from the pack directory.

## The pack module

A pack default-exports a `decide` function and a list of the properties it asserts.

```js
export default {
  id: 'pipe-write-coalesce',
  title: 'write coalesce',
  properties: [1, 2, 5],
  appliesTo(event) {
    return event.class === 'coalescible';
  },
  decide({ event, state, budget, at }) {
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

`decide` receives the event, the instance state, the live budget and the clock. It returns a decision. It never dials, and it never sleeps. Sleeping and sending are the harness's job, which is what makes the pack testable against a fixed list of events.

A decision is checked at one door, whether it was built with `decision()` or handed back as a plain object, whether the decider ran in process, inside a mash, or in a sandbox. The verdict and the action are a closed vocabulary, and three more rules ride with them:

- **The reason is a string, and there is one.** The reason is the record's answer to why, so a decision without one is refused with `pipestruct_bad_decision` rather than written as a receipt with a hole in it. A missing reason used to reach the trace and be found only by an audit, after the run had reported success.
- **The key is a non-empty string or nothing.** The key becomes the merge group and the map key that groups writes, so a number, an object or an empty string there is a group nobody can name. The empty string is refused because `??` does not treat it as absent, and a decision that named it would fold unrelated writes into one group.
- **A decision is readable.** The door copies the fields the decider wrote, so a throwing getter or a proxy's `ownKeys` trap is `pipestruct_bad_decision` with a detail, not a `TypeError` out of the one door every decider crosses.
- **The merge mode is `coalesce` or `squash`.** The two are not the same effect: coalesce keeps the last write per key, squash folds the group into one operation. A typo used to fall through to coalesce, so a pack that meant squash silently discarded writes. A merge is also checked against the event it decided: a coalesce needs a `coalescible` event and a squash needs a `squashable` one, refused as `pipestruct_bad_decision` where the decision is made rather than during the flush.

An event's own key is held to that rule where the event arrives, in the frame's normalize step. A key is a merge group, so `""`, a number, an object or a boolean is refused as `pipestruct_bad_event` naming the event, rather than becoming a group nobody can name. The empty string is the one that bit: `event.key ?? event.id` does not treat `""` as absent, so every write that named one folded into a single merge group and the earlier payload was gone with both receipts saying `merge`. The Python port read the same field as `event["key"] or event["id"]`, which does treat it as absent, so the two engines planned different runs from one event list.

A sandboxed decider gets the same answer under the worker's own name, `pipestruct_worker_protocol`, because the frame cannot tell a pack that is wrong from a pack that is lying. A mash refuses the member that broke the rule and names the rule, rather than letting a member's decision be outranked into silence or its missing reason be filled in by the mash.

## The operation classes

The class belongs to the operation, not to the pipe. A pipe that receives a class it cannot honor refuses rather than guesses.

| Class | Meaning | Legal actions |
| --- | --- | --- |
| read | Safe to repeat, safe to cache | forward, merge |
| squashable | Many operations become one with an identical effect | forward, merge |
| coalescible | Last write wins for the key | forward, merge, defer |
| serial | Every operation must happen, in order | forward, defer |

A serial operation offered to a squash is a refusal with the code `pipestruct_squash_refused`. Two comments cannot become one without lying. The merged id is `squash:<key>`, and a key that is not a string is named through `show`, so the lever returns an id instead of throwing out of the name it was building. A coalescible write with no key is its own group named by its id, in the lever and in the connector plan, so two keyless writes never share a call id or a source list. A plan refuses a classifier answer whose class is outside the four the contract names, because that operation would otherwise fall through every branch and vanish.

## The verdicts

Four verdicts, and two honest non-verdicts that report without colouring a ledger.

| Verdict | Meaning |
| --- | --- |
| HELD | The pipe absorbed the pressure and the call reached the wire once |
| SHAPED | The call reached the wire in a different form than it arrived |
| LEAKED | Something escaped the policy, or the receipt disagrees with the effect |
| BOUNDED | The budget stopped the call, and it is deferred with a named reason |
| skipped | The pipe does not apply here, and says so |
| unreadable | The pipe could not decide, and says so |

## The receipt

Every decision emits a receipt. A receipt names the pipe, the event, the key, the class, who spent it, the verdict, the action, the reason and the outcome.

The attribution block answers three questions at once: which consumer, which capability, and which budget line. The consumer is the traveler when a fabric is in play and the pipe itself when the pipe is the caller. It is always present, and `audit` treats a forward without one as a LEAKED finding, because a forward nobody can attribute is a forward nobody can bill or bound. A reason is mandatory, and the harness refuses a decision without one, so an unexplained decision cannot be logged.

## The six properties

These are the contract. Every pipe asserts some subset, and `audit` reads a recorded trace and checks all six.

1. Conservation. Every accepted event is forwarded, merged, deferred or dropped with a named reason. Nothing vanishes silently.
2. Last write wins. The effect that survives for a key is the final write for that key. An earlier forward is legal only as a named exemption.
3. Idempotence. One effect per delivery identity, so a retry cannot double a mutation.
4. Budget boundedness. Forwards never exceed the declared budget, and exhaustion defers with a named reason.
5. Attribution. A forward names its consumer, its capability and its budget line. A record that cannot answer that is LEAKED, and `audit` checks all three rather than accepting a consumer alone.
6. Ordering per key. The effect order matches the arrival order.

A plan with no key has no per-key order, and `audit` skips it for the last-write-wins and ordering properties rather than grouping every keyless plan under `undefined`. `orderPerKey` refuses an event whose `seq` is not a whole number with `pipestruct_bad_event`, because a queue that carries no sequence cannot be compared and a missing sequence used to be reported as ordered.

## The trace

The trace is written before the forward, never assembled after the run. A record reconstructed at the end is a summary, and a summary is what you get when you could not afford a record.

```bash
pipestruct audit --trace labs/trace.json
pipestruct replay --trace labs/trace.json --pack packs/public/pipe-write-coalesce
```

Property 2 counts only a write or merge as the final write for a key; a `drop`, a `defer`, and a forward that settled as a deferral are not later writes. A plan whose action is `defer` is queued rather than settled, so `audit` does not demand a settle for it; a `merge` settles through its flush. A `settle` with no plan is an effect nobody decided, so property 1 reports it instead of ignoring the orphan. `audit` reads offline and never dials. `replay` re-runs the recorded decisions against the virtual rendering, so a run can be reproduced without spending a single call. A replay compares the action, verdict, reason and key, not only the action: two runs that both forward but disagree about the reason are not deterministic. `run --trace` checks the path before it decides an event: an existing path must be a regular writable file, so a device or a FIFO is refused as `pipestruct_bad_usage` rather than accepting the run and failing after the effect it was meant to witness. A plan also carries an event name that is a non-empty string and a class from the four operation classes, because audit maps a settle to its plan and reads the class for last-write and ordering; a settle carries the event name. An entry is a plan or a settle, and a plan carries an action from the closed vocabulary, a key that is a non-empty string or nothing, and a whole-number sequence that is required rather than optional; anything else is `trace_missing`, because a trace the reader cannot name is not evidence and a key or a sequence audit cannot compare is a crash dressed as a record.

## The tiers

| Tier | Publishes | May dial |
| --- | --- | --- |
| local | no | yes, with an armed key |
| private | no | yes, with an armed key |
| staging | yes | no |
| public | yes | yes, with an armed key |

`staging` is the tier where the transparency promise and the safety invariant are the same fact. Its receipts are publishable, and nothing in it dials. A tier never widens without a grant, and the refusal is `pipestruct_tier_widened`.

## Renderings

| Rendering | Dials | Notes |
| --- | --- | --- |
| virtual | no | Records the effect. The default for every test and every replay |
| file | no | A local write, keyed by the event key |
| srv | no | A stdio frame for an out-of-process worker |
| http | yes | Needs an armed key and an injected transport |
| forge | yes | Needs an armed key and an injected transport |

Every rendering is a door a payload crosses, so a payload JSON cannot carry - a cycle, a `BigInt`, a function, a `Symbol`, or a `toJSON` that returns nothing - is refused as `pipestruct_bad_event` naming the event, including in `virtual`, whose recorded byte count is a claim that the payload could have been sent. A typed array is refused at the same door, because `Object.freeze` cannot freeze one and the frame freezes the event before any extension sees it. The freeze walks the whole payload, not a fixed depth, so a nested value is not a hole, and a nested getter that throws is a `pipestruct_bad_event` rather than a stack. That count is UTF-8 bytes of the JSON a transport would send, in both engines: `.length` counts UTF-16 code units, so every non-ASCII payload was undercounted by half, and the Python port counted the `\uXXXX` escaped form instead, so the same payload recorded 13 bytes here and 18 there. A thrown value with no string form, such as a `Symbol` or a null-prototype object, is named through `errorText`, so a stage, hook, rendering or document refusal never throws while naming what it refused. A rendering that dials refuses while unarmed with `pipestruct_unarmed_rendering`. A rendering name that is not a string is `pipestruct_unknown_rendering` before it is used as a property key, so a value that cannot become a primitive is a refusal rather than a `TypeError` out of `hasOwnProperty`. A rendering object's own name is printed through the same safe formatter when a refusal quotes it, so a `Symbol` name is `pipestruct_bad_event` rather than a `TypeError` out of the sentence. Armed and given no transport, it refuses with `pipestruct_unimplemented_transport` rather than opening a socket of its own. A transport that throws is `pipestruct_transport_failed`, not a stack from the effect. The transport is always injected by the caller, so a test cannot accidentally reach the network. A pipe in `request/before` refuses a dialing rendering before the first event is planned, because that phase decides and refuses and the dial belongs to `request/during`; a virtual rendering remains legal there.

## Pacing

A dialing rendering takes an optional `pace` lever, and `services/token-bucket` is the one that ships. The frame checks the budget before it takes a pace token, because a call that never happens must cost neither a call nor a token, and a token taken for a budget that then refuses is returned with `release`. An empty bucket defers the event with the reason `paced, no token` and a `BOUNDED` verdict, and the deferral carries a `maxAgeMs` like any other.

The bucket is a ceiling, so both halves of it are checked. `take(n)` is a positive whole number of calls, refused with `pipestruct_bad_spend` otherwise: a negative count used to mint tokens above the ceiling, so one call bought a burst, and a burst is the one thing a bucket exists to prevent. A capacity is a non-negative whole number and a refill rate is a finite number, refused with `pipestruct_bad_event` otherwise. Zero is a real answer on both: a bucket that starts closed and opens as it refills is how a kill switch is built. A value the refusal cannot print, such as a `Symbol` or a null-prototype object, is named through `show`, so a bad take is `pipestruct_bad_spend` and not a `TypeError` out of the refusal.

`expire` is the other half of a deferral. It refuses a queue entry whose `expiresAt` is not a whole number with `pipestruct_bad_event`, because an event that never carried a deadline would stay live forever, which is the black hole `deferEvent` refuses to create.

The frame never sleeps and never retries. A sleeping frame is a blocked process with no receipt, and a retrying frame is a hidden policy. Retry, timeout and circuit breaking belong to the transport, which is the caller's code. What the frame guarantees is narrower and more useful: it decides once, it records why, and it never sends more than the pace allows.

`examples/github-forge` is the whole path in one file: the `github-rest` connector shapes the request, the bucket paces it, a pipe decides, and `flush` is the only part that touches a socket.

## The connector's request

The `github-rest` connector builds the URL, so it is where a caller's `path` stops being a string and starts being a destination. The token travels with that request, which makes the path a place a credential can be sent. Three rules, all refusals:

- **The path is relative or it is not sent.** `https://evil.example/x` and `//evil.example/x` both resolve off the base and carry the `Authorization` header with them, so a path that does not start with a single `/` refuses `pipestruct_off_origin_request`. So does a path that normalises out of the base's own prefix: a GitHub Enterprise API lives under `/api/v3`, and `..` segments would climb out of it.
- **The method is one of seven.** A method carrying a space or a CR is a request line, not a method, and it refuses `pipestruct_bad_event`. The connector upper-cases what it accepts, so `patch` and `PATCH` are the same request.
- **A header value is a value.** The `etag` becomes `If-None-Match`, so a non-string or one carrying a control character refuses `pipestruct_bad_event` instead of splitting the request.

The base path is kept rather than replaced, which is what makes an Enterprise base work: `https://ghe.example/api/v3` with `/repos/acme/widgets` is `https://ghe.example/api/v3/repos/acme/widgets`, not `https://ghe.example/repos/acme/widgets`.

A base that is not a URL is a refusal too. `new URL('not a url')` throws a `TypeError`, so the connector catches it and refuses `pipestruct_bad_usage`, and an event that is not an object refuses `pipestruct_bad_event` before `event.payload` is read. A base that cannot be printed and a method that is not a string are the same refusal rather than a `TypeError`, and both connector entry points check their options object before reading a field. The same door checks the clock, the max age and the backoff: the clock is a whole number, the max age is a positive whole number, and the backoff is a function, so a `Symbol` clock is `pipestruct_bad_event` before a transport is called.

## A door checks its declaration

Every public function in the frame takes an options object, and each one refuses the shape it cannot use before it reads a field. A missing argument is a code, never a `TypeError` out of a destructuring pattern. That holds for `runPipe`, `runWorker`, `runForeignWorker`, `createStage` and its `step`, `createTrace`, `createLedgerBudget`, `registry.provision`, `registry.get`, `planWrites`, `sendPlan`, `sendReads`, `scanSurface`, `assertSurface`, `watchTraveler`, `loadPack`, `createRenderings`, `resolveRendering`, `forbiddenIn`, `assertService`, the `srv/http` binder and every verb in `verbTable`. A response cache handed to the gate is the object `createResponseCache` returns: `key`, `get`, `set` and `run`, copied once for the same reason. An in-flight cap handed to the gate is the object `createInFlight` returns: `acquire`, `release` and a positive `waitSeconds`, checked before the plan is walked. Those fields, and a budget's, are copied once and the copies are used, so a getter cannot answer the gate and the call differently.A single `subject` handed to the gate is copied once, before the plan is walked, and must name a kind; a call's own subject is read once per call. A call handed to `sendPlan` is copied once and must have a non-empty id, so the weight it spends, the id it defers under and the receipt it produces all come from one read. An operation handed to `planWrites` and the classifier answer it produces are copied once for the same reason, and a call's `op` and `headers` are frozen before the transport sees them. Its payload is serialized once, parsed back from that string and deep frozen, so the call carries the JSON the wire carries rather than the caller's object. A per-call subject is copied once per object and frozen, so a shared subject cannot answer one kind for the first call and another for the second. A cache entry is copied once before the store and the receipt read it, so a body or status getter cannot make a 304 record a body the cache did not hold. The entry read at `store.get` is the entry the flight revalidates and records, and a 304 needs a non-empty validator. A cache body is copied when it is stored. A run result, a receipt's nested attribution and outcome, a validated record, a fabric, a trace handle, a stage, a table pack, a renderings table, a hook registry, a fanout body and a loaded pack are all frozen or copied at the door that returns them, so evidence cannot be extended or relabelled after the fact. A worker wire requires `ready` first, an id equal to the manifest name, and a zero exit after its last answer, so a child that answers and dies is not a finished run. A registry instance and its table are frozen, while its armed key remains mutable through an accessor. A tenant clock is read through a bounded door and must be finite. A trace, a stage and their fields are read once, and a stage's done summary, an audit's findings and each rendering object are frozen. An options object whose own getter throws is `bad_usage` rather than a `TypeError` out of the door that exists to refuse. A budget reset with a null subject value is `bad_event` instead of clearing every row, and `resetAll()` is the named whole-table clear. A mash options getter, a rendering lookup, a table declaration or rule, a trace plan entry, a record payload, an agent definition or gate and a fabric object declaration are each read through a guard, so a throwing getter is the door's own refusal code. A value `copyFrozen` cannot read is `bad_event` rather than a `TypeError`. A lever copies each event before it compares or schedules it, and a squash id is a non-empty string or nothing. A planned operation names a method, a path and a whole-number sequence; a classifier answer carries a non-empty key or null, a positive whole-number weight, boolean flags and an object subject or null. A hand-built call is checked at the transport door for its method, path and headers, and a lock is released only by the holder that acquired it. A layer entry whose source cannot be read is a finding, and a record meta or agent gate budget read that throws is `schema_violation` or `bad_manifest`. A `runPipe` reads a pack's identity and method once and a traveler's id and assert once, into frozen handles. A traveler guard reads its id, layer, permissions and objects once, and a worker copies the traveler permissions once into the init message. A rendering is read once by `resolveRendering` and again by `runPipe`, so a stateful `dials` or `send` getter cannot answer the staging gate and the effect differently. A stage seals its receipts and copies the groups and objects its narrowed traveler advertises. A record's fields are read once before validation. An action reads a trace's entries list once before it validates or walks it. An expiry returns frozen copies of the events that stayed and aged out. A trace file is copied and frozen at `fromJSON`, so the validator and the audit read the same document. A table pack copies its answers and property list at load time, and a pack's hook table is read once and cached for the pack object. A trace is append-only: `plan` and `settle` copy and freeze the entry, `entries` hands back a frozen list, and `toJSON` returns a frozen copy, so a caller that keeps the object it planned with cannot rewrite the record after the effect. A value that is not a plain object or an array is cloned rather than walked, so a non-JSON body keeps its value. Every lever returns its own frozen copy of an event, and a squash freezes its payload and absorbed ids. A transport response is copied once before backoff and the receipt read it, with its headers and body frozen. The same door checks its shape: a status from 100 to 599 and headers as an object or null, in both the read and write paths, so a transport that returns nothing or a string status is `bad_event` rather than a sent call with no usable reply. A `sendPlan` payload is copied and deep frozen, and `squash` returns a frozen copy of the op it was given. A read and its op are copied once before the cache key and the transport, so the method a read is keyed under is the method it dials. A budget handed to the gate is the object `createSubjectBudgets` returns: `peek`, `spend` and a positive `windowMs`, with `record` a function when it is present, checked before the plan is walked. A subject budget separates the two directions: `spend` is the pre-flight door and `false` means a full row, while `record` accounts a call the forge already answered and may take the row past its limit. The two functions a pack imports from `contract` follow it: `decision()` with no verdict is `pipestruct_unknown_verdict`, and `receipt()` with no pipe, no event or no decision is `pipestruct_bad_usage`, `pipestruct_bad_event` or `pipestruct_bad_decision`. A record's `payload`, `meta` and each ref are checked for object shape before any key is read, so a `null` there is `pipestruct_schema_violation`. A refusal names its code through `show` when the code is not a string, so `refuse(Symbol())` is `pipestruct_unregistered_code` rather than a `TypeError` out of the error path. The rule is the one the file doors already follow, applied to every door: a declaration read before it is checked is a stack waiting for a null argument. A JSON file read is bounded at 64 MiB by default and refuses a larger file with the verb's own code, and a caller that needs another bound passes `maxBytes`. It reads a regular file only, so a FIFO or a device cannot block the read or stream without end, and it reads at most the bound plus one byte from the descriptor it opened, so a file that grows after the size check is refused rather than read past the limit. The same bounded read backs an agent definition, a pack source scan and the package.json lookup that decides a module type, and the lint reads a pack manifest through the JSON door rather than its own parse. Options are read from the fields the caller wrote, so a field inherited from a prototype is not a default anybody declared. A pack's hook table crosses the same rule: the loader validates one read and returns that copy, so a getter that answers once cannot throw or change after the gate. A mash reads each member's id, decide, appliesTo and hook table once for the same reason, and a field read that throws is `bad_mash` rather than a stack. The same rule holds inside a run: an event, a decision and the fields a pack publishes are copied from the object before they are read, so a prototype cannot supply an id, a class, a verdict, a reason, a merge mode or a hook table.

## Output paths

A header value this engine reuses is held to the same rule as one it reads from an event: the cache refuses a stored etag carrying a control character, and the read path refuses it again before the wire.

A path this engine writes is held to the same rule as a path it reads: a directory, a FIFO or a device is `bad_usage`, refused before the write. The trace path is checked before the run, and every other output is checked when it is opened.
