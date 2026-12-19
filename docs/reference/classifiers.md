---
title: "Classifiers"
description: "One question about a write, four answers, and the providers that supply them as data. Why the engine is not shaped around GitHub."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 11
permalink: /reference/classifiers
layout: default
version: 0.2.0
---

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
  differently on the second call is not a rule.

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

`connectors/github-rest/gate.js` is one consumer. `planWrites()` squashes what
can be squashed, merges per key what is last-write-wins, paces what is serial,
and sets reads aside so they never spend the content budget. A repeated named
write with an identical payload is dropped as a duplicate; a repeated named
write with a different payload is not, because that is a client bug and the
provider should say so out loud.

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

`classifier.subject(operation)` returns `{ kind, value, why }`. The vocabulary is closed (`token`, `channel`, `account`, `address`, `session`), because a kind nobody counts per is not a budget. A provider may also read a *value* off the route when the route carries it:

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
budgets.peek({ kind: 'token', value: 'ghp_...' });    // { spent, remaining, exhausted }
budgets.reset({ kind: 'token', value: null });        // a new window for every row
```

Three teeth, and each one is a defect it prevents:

- **A full row defers, it never drops.** `sendPlan(plan, transport, { budgets, subject })` turns a full budget into a deferral that waits exactly one window. `sent + deferred` always equals the calls in the plan.
- **The table is capped.** A subject is a caller-supplied string, and an uncapped map keyed by caller-supplied strings is a memory leak with a rate-limit costume. Past the cap the gate refuses (`budget_exhausted`) rather than evicting a row, because forgetting a subject's spend is how a limit stops being a limit.
- **A row needs a value to exist.** Spending against `{ kind: 'token', value: null }` is refused: a budget with no owner is a number, not a limit.

`test/subject-budget.test.mjs` is the proof: a loud token cannot spend a quiet one's limit, two tokens through the same plan each spend from their own row, a full budget defers rather than drops, and the cap refuses instead of forgetting. `scripts/soak.mjs` runs three tokens through a week of five-hour windows and asserts every row resets at its boundary and never overspends.

## A provider that is not a forge at all

`classifiers/openai.mjs` is the third provider and the one that settles the "is this GitHub-shaped?" question: an agent API's writes are billable artifacts (`serial`), its message appends are unions (`squashable`), and its assistant settings are last-write-wins (`coalescible`). Forty embedding calls for one model become one call with the union; two completions stay two, because each is a charge. `labs/agent-surface.md` is the design note, including the two extensions agents need that forges do not (`rule.weight` for token-priced APIs and `abort` for a superseded generation) and the questions coreforge should answer before either is built.
