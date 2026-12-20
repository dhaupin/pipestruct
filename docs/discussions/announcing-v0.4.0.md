---
permalink: discussions/announcing-v0.4.0/
layout: default
title: Announcing pipestruct v0.4.0
description: pipestruct v0.4.0 - the classifier becomes an engine with providers, a budget learns whose limit it spends, and a trace becomes a receipt a .this tree can carry.
version: 0.4.0
---

# Announcing pipestruct v0.4.0

pipestruct is the engine an extension calls when it needs something dangerous done: the frame holds the credential and the rate limit, the extension holds an intent. v0.4.0 makes three of those words load-bearing. A classifier is a provider, not a GitHub function. A budget has an owner, not a number. A run leaves a receipt, not a log line.

```bash
npx pipestruct@0.4.0 --help
```

## What landed

**The classifier is an engine with providers.** A classifier answers one question: what is the identity of this write. The four classes are a fact about writes, not about GitHub, and what differs between services is where the identity comes from - the route, the client, or the payload. GitHub's rules moved to `classifiers/github-rest.mjs` as data, and a provider is a list of rules: add a file rather than edit the engine. An unrecognised write is always serial, and that default is not configurable.

**A second provider that proves the seam.** Stripe uses `POST` for both create and update, so `POST /v1/charges` is an artifact and `POST /v1/customers/cus_1` is an edit - which a method-keyed classifier gets wrong half the time. It also lets a client name its own write with an `Idempotency-Key`, which does not merge the write but does make it retry-safe.

**A budget has an owner.** Classification answers what a write is, not whose limit it spends. GitHub counts per token, Slack per channel, Stripe per account, a site per address. A provider now declares a subject kind, the classifier answers it, and the caller supplies the credential, so the engine knows what a service counts and never derives a secret. A full row defers the call for exactly one window instead of dropping it, so `sent + deferred` always equals the plan.

**A call's cost is its weight.** A forge charges a call and an agent API charges tokens or inputs, so a budget that counts calls lets one request spend a day's allowance. A rule may declare `weight` as a positive integer or a function of the operation; the default is 1, so every existing provider is unchanged.

**The nine stages bite at the point of action.** A step receives a narrowed traveler whose `permissions` hold only what its stage allows, and whose `assert()` refuses with `stage_refused` naming the phase's duty. The narrowing is a refusal, not a trim, because a trimmed traveler looks like a granted one.

**A run leaves a receipt a `.this` tree can carry.** `pipestruct receipt <trace.json>` turns a trace into a content-addressed record, closed at every level and checkable offline by a tool that never heard of pipestruct. `meta.action` is the most severe thing the run did rather than the most frequent, because a receipt that says `forward` for a run that dropped an event is a receipt that lies.

**A week is 34 blocks of five hours.** The soak replays a seeded burst against a virtual clock with a transport that refuses every seventh call, and checks every block: every operation accounted for, no merged call without a key, no deferral shorter than its retry-after, no call past the forge's hourly ceiling. A week is 1,360 operations to 812 calls, 402 reads, 89 superseded, 235 deferrals.

## Fixed

- `refuse` was never imported in `src/verbs.mjs`, so a missing argument in the `agent` and `agents` guards was a `ReferenceError` instead of a refusal.
- An agent definition whose file name disagrees with its `name` field is refused, naming both. It is two identities for one agent otherwise.
- `version:set` is idempotent: a second run at a version that already has a changelog section no longer mints a second, empty heading.

## Verification

- `npm test` passes, including the registry-provider, weight, abort and agent-schema cases.
- `npm run soak` replays the week and checks every block.
- `npm run check` and `npm run lint:docs` are green on this tree.

The full list is in [CHANGELOG.md](https://github.com/dhaupin/pipestruct/blob/staging/CHANGELOG.md).
