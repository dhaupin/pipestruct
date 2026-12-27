---
title: "Classifiers"
description: "One question about a write, four answers, and the providers that supply them as data. Why the engine is not shaped around GitHub."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
permalink: reference/classifiers
layout: default
version: 1.0.0
---

# Classifiers

A classifier answers one question about an operation: **what is the identity
of this write?** Everything the gate does follows from the answer.

| class | identity | effect of a repeat |
|---|---|---|
| `read` | none | free, and a conditional request costs no quota |
| `serial` | a fresh one every call | a second artifact |
| `coalescible` | one per key | the same write, so the last one wins |
| `squashable` | one per key | the same write, and the effects union |

That is not a fact about GitHub. It is a fact about writes, and every service
has the same four shapes somewhere. What differs between services is **where
the identity comes from**, and that is the part a provider supplies:

| identity | who names the write | example |
|---|---|---|
| inferred | the route | `PATCH /repos/o/r/issues/7` is issue 7 |
| declared | the client | an `Idempotency-Key` header |
| derived | the payload | a GraphQL input id |

## The engine is the clay, the invariants are the teeth

A provider is data: a list of rules, each naming the methods, the route
pattern, the class, the identity source and the key. Adding a service means
adding a file in `classifiers/`, not touching the engine.

The engine refuses any provider that could lose a write:

- the default for an unrecognised write is `serial`, and it is not
  configurable, because a slow write is a latency problem and a dropped write
  is lost data;
- a rule that merges must name where its identity comes from and how to build
  the key, because `coalescible` without a key is a wish;
- a rule may only classify a write method;
- a stateful regular expression is refused, because a rule that answers
  differently on the second call is not a rule;
- a pattern that matches a control character is refused, because a path cannot
  carry a tab, a newline, a carriage return or a NUL, so such a rule would never
  fire. This is not hypothetical: the npm unpublish rule was written
  `/^\/([^/]+)\/-\rev\/([^/]+)$/`, where `\r` is a carriage return rather than
  `\/` and `rev`, so it compiled, never matched, and an unpublish fell to the
  default with no `immutableKey` - two unpublishes of one revision were allowed.

## Two providers, deliberately unlike each other

`classifiers/github-rest.mjs` is the consumer this engine was written for, and
the hard case: GitHub has no idempotency keys, so every identity is inferred
from the route. A comment is an artifact and a repeat of one is a second
comment.

`classifiers/stripe.mjs` is the contrast. Stripe uses `POST` for both create and
update, so `POST /v1/charges` is an artifact and `POST /v1/customers/cus_1` is
an edit, and a classifier keyed on the method would be wrong half the time.
Stripe also lets the client name its own write, which does not merge it: the
name says "this is the same request", not "this is the newer one", so the class
stays `serial` and only the retry safety changes.

## What the answer is used for

A rule class that is not one of the four is refused by name through `show`, so a `Symbol` is `bad_manifest` rather than a `TypeError` out of the sentence that names it.

`connectors/github-rest/gate.js` is one consumer. `planWrites()` squashes what
can be squashed, merges per key what is last-write-wins, paces what is serial,
and sets reads aside so they never spend the content budget. A repeated named
write with an identical payload is dropped as a duplicate; a repeated named
write with a different payload is not, because that is a client bug and the
provider should say so out loud.

`explain()` prints the key through `show`, so a provider key function that returns something other than a string is a readable line rather than a `TypeError` out of the sentence that explains it.

A plan is a JSON wire, so every payload is serialized when the plan is built.
A payload JSON cannot carry - a cycle, a `BigInt` - is `bad_event` naming the
operation, at plan time, because a transport would otherwise throw later with
no operation attached to the error. That check runs for every class, not only
for the named writes whose duplicates are compared.

`sendPlan()` turns a throttle into a deferral carrying the provider's own
number, with a maximum age that always outlives the wait it was given.

## Adding a provider

Write the rules as data, name the identity source for every rule that merges,
and let the default be serial. If the service has a way for a client to name a
write, supply `declaredKey` and the engine will make artifacts retry-safe
without merging them. `test/classify-core.test.mjs` is the shape of the test
that proves a provider: one artifact, one replace, one declared write, and a
route the rules do not recognise.

## What a write spends from: the subject

Classification answers *what* a write is. It does not answer *whose limit it spends*, and those are different questions. GitHub counts the primary limit per token; Slack counts per channel; Stripe counts per account; a public site counts per address. A gate holding one number for all of them is either unfair to the quiet client or generous to the loud one.

So a provider may declare a **subject**: the kind of thing its service counts.

```js
export const githubRest = createClassifier({
  id: 'github-rest',
  subject: { kind: 'token', why: 'GitHub counts the primary limit per token' },
  rules: [ /* ... */ ],
});
```

`classifier.subject(operation)` returns `{ kind, value, why }`. The vocabulary is closed (`token`, `channel`, `account`, `address`, `session`), because a kind nobody counts per is not a budget.

**A subject may also be declared per rule**, because one provider can be several services at once. `classifiers/registry.mjs` publishes to npm, PyPI, crates.io and a container registry, and those count three different things: a token, an account, and an address. One release therefore spends from three rows, and each call carries the kind it spends from:

```js
{ methods: ['PUT'], pattern: /^\/(@[^/]+\/[^/]+|[^/@][^/]*)$/,
  subject: { kind: 'token', why: 'npm counts per token' }, /* ... */ }
```

A merge spends from one row or it is not a merge: a coalesce or a squash whose members name different subject kinds is refused (`bad_event`), because one call cannot charge two budgets. A member that names no subject spends from the default `token` row, so it agrees with a token member rather than disagreeing with it.

The subject follows the rule that classified the operation, `when` included. A route can carry two rules for two operations, and the second rule's subject is the one that call spends from. Reading only the first route match charged one conversation's limit to another.

`retry-after` is read in both forms the standard allows: delta-seconds, and an HTTP-date. A date is only honoured when it names a month, because `Date.parse` reads loose strings (`2015` is a year), and a reader that guessed at those would invent waits no forge sent. A date in the past is a one-second wait rather than a negative one.

A throttle reader is a reader, not a place a response can throw: a status, a header table or a clock it cannot read answers `null` rather than a `TypeError`, and the header table has a null prototype so a `__proto__` header cannot hide the one that matters. A throttle header is capped at an hour before it becomes a deferral, and `retryAfterAsked` carries the number the forge sent when it was larger. A proxy can put any number in `x-ratelimit-reset`, and a queue parked for as long as a header says is a queue that never runs.

`sendPlan(plan, transport, { budgets, subjects })` then takes a value per kind - `{ token, account, address }` - or a function that is handed the call. A single `subject` is still allowed, but only when every call in the plan shares that kind; one value answering for two rows is the engine guessing, so it refuses and says which two kinds it saw.

A declared key makes an artifact repeatable, not cheaper: a serial rule keeps its `weight` when the client names the write, because the name changes repeat safety and not what the call costs.

A provider may also read a *value* off the route when the route carries it:

```js
subject: {
  kind: 'channel',
  from: (operation) => operation.path.match(/^\/channels\/([A-Z0-9]+)/)?.[1] ?? null,
}
```

A provider that declares nothing gets the safe reading: `{ kind: 'token', value: null }`, meaning *a per-credential limit, and the credential is the caller's*. That is the common case, and the wrong default (no budget at all) is the one that lets a fleet exhaust a shared quota.

**The engine never derives a credential.** `value: null` is the engine saying "this is yours to supply", not a gap. A gate that read a token out of a payload would be a gate that logs secrets.

The spending side is `createSubjectBudgets`:

```js
const budgets = createSubjectBudgets({ limit: 5000, windowMs: 3_600_000, maxSubjects: 64 });
budgets.spend({ kind: 'token', value: 'ghp_...' });   // false means the row is full
budgets.record({ kind: 'token', value: 'ghp_...' });  // a call already made, may pass the limit
budgets.peek({ kind: 'token', value: 'ghp_...' });    // { spent, remaining, exhausted }
budgets.reset({ kind: 'token', value: null });        // a new window for every row
```

Four teeth, and each one is a defect it prevents:

- **A payload is the parsed JSON wire copy, deep frozen.** The plan serializes the payload once, parses that string back, and freezes it before the classifier sees it. The call carries what the wire carries, so a classifier or a transport cannot rewrite the receipt after `payloadJson` named the bytes the plan was made from, and a `toJSON` cannot leave a function where the receipt says data.
- **A cached body is copied when it is stored.** `createResponseCache.set` held the caller's body by reference, so a later mutation rewrote a cached answer and the receipt that named it. The body is copied and frozen with the entry, and `get` hands that copy to every reader.
- **The cache entry the gate read is the entry the flight uses.** `sendReads` builds the validator and the 304 body from the copy taken at `store.get`, so a `store.run` that was handed a different or missing entry cannot make the request and the receipt name two entries. A 304 is accepted only when that copy carries a non-empty etag, because a 304 to a plain read is not a revalidation.
- **A table pack copies its answers and properties.** `packFromTable` validated the manifest and then kept `properties` and nested `extra` objects by reference, so mutating the declaration after load changed the decisions the loaded pack made. Every answer and the property list are copied and frozen at load time.
- **A value that is not a record is cloned, not walked.** `src/copy.mjs` copies a plain object or an array field by field; a `Date`, a `Map`, a `Set` or a `Buffer` is cloned with `structuredClone` instead. Walking one as a record turned a non-JSON response body into `{}` and a receipt lost the value it was naming. A typed array view cannot be frozen with elements, so its clone is returned unfrozen.
- **Every lever returns its own frozen copy.** `coalesce`, `pace` and `deferEvent` no longer hand back an event whose `op`, `payload` or `subject` is shared with the input, and `squash` freezes the merged payload and the ids it absorbed. A caller that keeps a lever's result and mutates its input cannot rewrite the result.
- **A transport response is copied once.** `sendPlan` and `sendReads` read the response into one frozen object before `backoff` and the receipt see it. A `headers` getter that answered one set to backoff and another to the receipt used to make a sent call record a throttle it never honoured. The response headers and body are frozen too.
- **A cache entry is copied once.** A custom cache decides what `run` hands back, so its `body` and `status` are read into one frozen entry before the store and the receipt use them. A getter that answered one body to the store and another to the receipt used to make a 304 record a body the cache did not hold.
- **A per-call subject is copied once per object and frozen.** A classifier that returns the same subject object for every operation used to hand each call a mutable object, so a `kind` getter could answer `token` for the first call and `account` for the second and spend one plan from two rows. The plan keeps one frozen copy per subject object.
- **A `sendPlan` payload and a `squash` op are copied before they are frozen.** A custom call's payload is deep frozen without freezing the caller's object, and `squash` returns its own frozen op so a later mutation of the input cannot rewrite the merged call.
- **A plan operation and the classifier answer are copied once.** The id, method and class used to classify and record a write come from one read, so a getter cannot be classified one way and recorded another. A `sendPlan` call also freezes its `op` and `headers`, because a shallow freeze left the receipt open to a transport that rewrote the object after the spend.
- **A call is copied once and needs an id.** The id and weight used for the row, the deferral and the receipt come from one copy, so a getter cannot spend one price and report another, and an unnamed call is `bad_event`.
- **A subject is read once and has a kind.** A single `subject` is copied before the plan is walked, so a getter cannot answer `token` for the first call and `account` for the second. A subject without a kind is `bad_event`, because a value with no row is not a subject.
- **A full row defers, it never drops.** `sendPlan(plan, transport, { budgets, subject })` turns a full budget into a deferral that waits exactly one window. `sent + deferred` always equals the calls in the plan.
- **The table is capped.** A subject is a caller-supplied string, and an uncapped map keyed by caller-supplied strings is a memory leak with a rate-limit costume. Past the cap the gate refuses (`budget_exhausted`) rather than evicting a row, because forgetting a subject's spend is how a limit stops being a limit.
- **A row needs a value to exist.** Spending against `{ kind: 'token', value: null }` is refused: a budget with no owner is a number, not a limit.
- **A budget crosses the gate as a shape, read once.** `sendPlan` and `sendReads` require `peek`, `spend` and a positive `windowMs`, and a `record` that is present is a function; the fields are copied so a getter cannot answer the gate and the call differently.
- **A call already answered is recorded, even past the cap.** `record` is the after-the-fact door: `sendReads` uses it for a conditional read the forge answered `200`, so the call is counted rather than silently dropped. `spend` stays the pre-flight door, and its `false` still means defer.

`test/subject-budget.test.mjs` is the proof: a loud token cannot spend a quiet one's limit, two tokens through the same plan each spend from their own row, a full budget defers rather than drops, and the cap refuses instead of forgetting. `scripts/soak.mjs` runs three tokens through a week of five-hour windows and asserts every row resets at its boundary and never overspends.

## The other half of a secondary limit: calls in flight

A rate limit is a count per window. A forge's secondary limit is also a count of calls open at once, and a bucket cannot see that: two calls that started together have spent the same two units whether they are still open or already answered. So the cap is its own counter, keyed by subject.

```js
const inFlight = createInFlight({ limit: 4, waitMs: 1000, maxSubjects: 64 });
await sendPlan(plan, transport, {
  inFlight,
  subject: { kind: 'token', value: 'ghp_...' },
  jitterRatio: 0.5,
});
```

Five teeth, and each one is a defect it prevents:

- **A full row defers, it never drops.** The call waits `inFlight.waitSeconds` and is named in `deferred` with `reason: 'in-flight'`. `sent + deferred` still equals the calls in the plan.
- **The slot is released on every path.** The transport call sits in a `try/finally`, so a transport that throws releases the slot rather than leaking it until the process exits.
- **One row per credential.** Two tokens through one cap do not share a ceiling, for the same reason two budgets do not.
- **The table is capped.** A subject is caller-supplied, so an uncapped map keyed by one is a memory leak with a concurrency costume. Past `maxSubjects` the gate refuses (`budget_exhausted`) rather than evicting a row, because forgetting an open slot is how a cap stops being a cap.
- **The cap crosses the gate as a shape, read once.** `sendPlan` and `sendReads` require `acquire`, `release` and a positive finite `waitSeconds`; the fields are copied for the same reason a budget's are.
- **The wait is jittered, and the jitter is data.** `jitter(seconds, { ratio, seed })` derives its offset from the call's own id, not a clock or a random source, so two calls deferred together retry apart and a replay of the same plan produces the same schedule. `jitterRatio` defaults to `0`, so a caller that does not ask for a spread gets the exact wait it got before. The same `jitter` applies to a budget deferral and a throttle deferral when `jitterRatio` is set, so a herd that hit any ceiling is spread by the same rule.

`test/in-flight.test.mjs` is the proof: two concurrent plans under one cap never put more than the cap in flight, a sequential plan still sends every call because each release precedes the next acquire, a throwing transport still releases its slot, and the jittered wait replays identically.

## The read side: a 304 costs nothing

A read is not a write, and the cheapest read is the one the forge answers without sending the body. GitHub and every other conditional-request server send an `etag` with a `200`, and a later request that carries `If-None-Match: <etag>` gets a `304` with no body and no charge against the rate limit. The engine keeps the body and the etag, and revalidates.

```js
const cache = createResponseCache({ maxEntries: 256 });
const { sent, deferred } = await sendReads(plan, transport, {
  cache,
  subject: { kind: 'token', value: 'ghp_...' },
  budgets,
  inFlight,
});
```

`planWrites` already separates `reads` from `calls`; `sendReads` is the door that sends them.

- **The key is the subject, the method and the path.** A private body is not another tenant's, so the subject is in the key. A subject with no value is refused rather than keyed as `null`, because a null in the key is every tenant at once. The method is folded to upper case, because `get` and `GET` are one request.
- **Two identical reads in flight are one call.** `cache.run(key, loader)` shares the promise, the shape the installation mint in `src/tenants.mjs` uses.
- **A 304 reuses the cached body and does not spend.** The budget is recorded after the response, because only a non-304 was a request the forge charged. A conditional read is allowed through a full row for the same reason, and a `200` is recorded even if that takes the row past its limit; a plain read that would spend is deferred (`reason: 'budget'`).
- **A key or entry whose fields cannot be read is `bad_event`.** The cache copies a declaration and an entry before it reads either, and a clock that throws is the same refusal, so a proxy or a getter cannot turn the cache door into a stack.
- **An entry without an etag is not stored.** An entry that cannot be revalidated is a guess, so a `200` without an `etag` leaves the cache empty and the next read is a full call. A stored status is a whole number from 100 to 599 and the clock is a finite number, so a malformed entry is `bad_event` rather than a `Symbol` in the next 304.
- **A cache is checked for every method the read path calls.** A custom cache with `key` and `run` but no `get` or `set` was accepted and then failed with a `TypeError` at the first lookup; the door requires all four, so the refusal names the shape instead of the stack.
- **A read and its op are copied once.** The id, method and path used to key the cache and the request the transport receives used to come from separate getter reads, so one read could be keyed as `GET` and dialed as `POST`. The copy is made before either.
- **A cache crosses the gate as a shape, read once.** The read path copies `key`, `get`, `set` and `run` once, so a getter cannot answer the door with one method and the first lookup with another. The cached etag is read once too, and only a string makes the read conditional: a non-string used to be truthy at the budget door and absent from the header.
- **A cache key is a non-empty string at the read path.** A custom cache that returns a `Symbol` from `key` is refused before `get` or `set` sees it, because a key the read path cannot print is not a key.
- **The transport sees `headers['if-none-match']`.** A transport that ignores the header still gets a `200`, so the cache degrades to single-flight and storing rather than breaking.
- **The cap evicts the oldest entry.** A cache is not a budget: forgetting a cached body costs a call, and forgetting a spend costs a limit.

`test/response-cache.test.mjs` is the proof: two identical reads are one call, a cached etag revalidates and a 304 reuses the body, a 304 without an etag is refused, a response without an etag is not cached, the subject is in the key, a full budget still revalidates a conditional read, the in-flight cap applies to reads, and a custom cache key or a malformed stored status is refused. A cache loader has no timer: its `run` loader is the transport call, a loader that never settles is a transport that never settles, and the deadline belongs to the caller. The frame does not add a clock to the cache.

## What a registry will not take twice: `immutableKey`

A forge merges writes; a registry refuses them. npm and crates.io will not take `pkg@1.0.0` a second time, PyPI never reuses a filename, and a container digest names its own bytes. That is not a merge opportunity and it is not a retry - it is a caller bug that the registry answers with a refusal and a flagged account.

So a **serial** rule may declare an `immutableKey`: the string that makes two operations *the same version*. A plan carrying two of them is refused at plan time, naming both operations and the key:

```js
{ methods: ['PUT'], pattern: /^\/(@[^/]+\/[^/]+|[^/@][^/]*)$/,
  class: OP_CLASS.SERIAL,
  immutableKey: (m, _q, op) => `npm:${m[1]}@${op.payload.version}`,
  why: 'a published version is immutable' }
```

```text
second and first are the same immutable write (npm:left-pad@1.0.0),
and a registry will not take it twice
```

Only a serial write may declare one - a merged class has no single version to name - and the same route shape can be both, which is the container registry in one line: `PUT /v2/:name/manifests/latest` is a pointer, so it coalesces, and `PUT /v2/:name/manifests/sha256:...` is a fact, so it is serial and immutable.

## A provider that is not a forge at all

`classifiers/openai.mjs` is the third provider and the one that settles the "is this GitHub-shaped?" question: an agent API's writes are billable artifacts (`serial`), its message appends are unions (`squashable`), and its assistant settings are last-write-wins (`coalescible`). Forty embedding calls for one model become one call with the union; two completions with no named conversation stay two, because each is a charge. A chat completion that names its `conversation` is one turn: the newest wins and the older one is cancelled with `abort`, because a streamed generation that lost is still arriving and still billed. `labs/agent-surface.md` is the design note, including the two extensions agents need that forges do not (`rule.weight` for token-priced APIs and `abort` for a superseded generation) and the questions coreforge should answer before either is built.

## What a call costs: `weight`

A class says *whether* a write may be merged. It does not say what the merge costs, and for a forge and an agent API those are different questions: a forge charges a call, an agent API charges tokens or inputs. A budget that counts calls lets one request spend a day's allowance.

A rule may declare a `weight`: a positive integer, or a function of the operation.

```js
{
  methods: ['POST'],
  pattern: /^\/v1\/embeddings$/,
  class: OP_CLASS.SQUASHABLE,
  weight: (_m, _q, operation) => operation.payload.input.length,
  key: (_m, _q, operation) => `embeddings:${operation.payload.model}`,
  why: 'embeddings are independent, so N inputs are one call with the union',
}
```

- The default is 1, so a provider that never mentions weight is unchanged.
- A **squashable** merge costs the **sum** of its parts **only when a provider declared a weight**, because the sum is the provider's own statement that a call is billed per item. Forty chunks are forty units whether they arrive as forty calls or one; three labels on a forge are still one API call, so a merge of undeclared weights costs 1.
- A **coalescible** merge costs only the **survivor**, because the superseded writes never happen.
- `sendPlan` spends `call.weight` from the subject's row, and a spend that does not fit is refused **whole** - a partially-spent budget would charge for work that was never done.

The honest limit: a pre-flight token estimate is a guess. Count the unit the caller already knows (inputs, items, rows) and leave token accounting to the receipt, which knows what actually happened.

## When a rule applies: `when`

A rule's method and pattern answer "is this route". Sometimes that is not enough: a chat completion is the same turn only when the caller names the conversation, and two unnamed completions are two charges rather than one turn. A rule may declare `when`, a predicate over `(match, query, operation)`.

```js
{
  methods: ['POST'],
  pattern: /^\/v1\/chat\/completions$/,
  class: OP_CLASS.COALESCIBLE,
  identity: IDENTITY.DECLARED,
  abort: true,
  when: (_m, _q, operation) => typeof operation?.payload?.conversation === 'string' && operation.payload.conversation.length > 0,
  key: (_m, _q, operation) => `turn:${operation.payload.conversation}`,
  why: 'a newer turn in one conversation supersedes the generation still streaming',
}
```

The predicate must return exactly `true` to apply. Any other value, including a truthy one, falls through to the next rule, and a rule set with no match is serial. That strictness is deliberate: a predicate that returns a string is a bug, and the fall-through is the safe class. A `when` that is not a function is a `bad_manifest` at build time, so a rule that cannot say when it applies is refused before it classifies anything.

Without `when`, the same route can only carry one class. The shipped `openai-agents` provider uses a named-conversation rule for the turn and a serial fallback for the same route, which is the safest way to give a streamed answer a loser to cancel without ever merging two unrelated charges.

## When a loser must be stopped: `abort`

Coalescing means the newer write wins and the older is named as superseded. For an agent generating a streamed answer, that is not enough: the older generation is still arriving and still being billed. A coalescible rule may therefore declare `abort: true`.

```js
{
  methods: ['POST'],
  pattern: /^\/turns$/,
  class: OP_CLASS.COALESCIBLE,
  abort: true,
  key: (_m, _q, operation) => `turn:${operation.payload.conversation}`,
  why: 'a newer turn supersedes the one still streaming',
}
```

`planWrites` then returns `cancellations`: the superseded ids whose rule asked for abort. The caller's job is to make the cancellation real (an `AbortController`, a cancel endpoint); the engine's job is to name it, so nothing disappears silently - including a generation that was already paid for.

`abort` is refused on any class without a loser. A `serial` write has no earlier version to stop, and a `squashable` merge has no loser at all: its parts all survive into the union. `test/abort.test.mjs` holds both refusals and the three lists (a call's `from`, `superseded`, `cancellations`) to the no-loss rule.

It is no longer a proposal with a test provider. The shipped `openai-agents` provider declares `abort` on a chat completion that names its conversation, so a newer turn cancels the one still streaming; `test/agent-classifier.test.mjs` proves the plan's `cancellations` list and `test/classifier-when.test.mjs` proves the `when` predicate that lets the same route carry both classes.

An etag is a header value, and the cache is the second door into `If-None-Match`: a stored etag carrying CR, LF or NUL is `bad_event`, whether it arrived on a response or from a custom cache. The connector checks the same rule on an event, so all three doors agree.
