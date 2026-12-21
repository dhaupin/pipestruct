---
title: "What it is"
description: "Five roles, the mechanism behind each one, and the one thing that is deliberately not extensible. Read this before the contract."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 2
permalink: reference/what-it-is
layout: default
version: 1.0.0
---

# What it is

An engine for extensions that need to do dangerous things safely.

The shape is a broker. An extension never holds the credential, the socket or the timer. It asks the frame, the frame holds the privilege, the registry says whether this extension may ask for this thing over this object, and the answer comes back as a receipt. It is the same trade a phone makes when it hands an app a privileged call without handing it root: the app gets the capability and not the keys.

What an extension gets is **access to a level**. Routing is a level. Egress is a level. Scheduling, state and a listening port are levels. Each level is a layer with a fixed capability, so an extension does not get "more permission", it gets a specific level over a specific object. A pack gets to decide on one pipe and cannot dial. A connector dials to one repository and cannot decide. A service holds a clock and cannot reach the network. The registry is what turns that from a convention into a check.

Among other things. The one line says why someone reaches for it, not the full inventory. It is also a mitigation layer (a response that cannot leave without a policy), a CI frame (a before that can stop a pipeline and an after that cannot rewrite it), a QoS throttle (four pure levers over a fixed list of events), and an audit trail (a trace you can read offline and check). The engine is the part that generalises; the rest is what it is currently good at.

Inside that, it is part router, part firewall, part classifier and part proxy, and the policy is fully extensible. Each of those words is earned by a mechanism that is in this repository, and each has a limit worth stating before someone assumes more than it does.

## The five roles

| role | the mechanism | what it refuses | the limit |
|---|---|---|---|
| **router** | the rendering table (`virtual`, `file`, `srv`, `http`, `forge`) and the instance registry, with `srv/http` routing `/pipe/<id>` | a dialing rendering with no armed key, and a route to an instance that was never provisioned | it routes by instance and transport kind, not by upstream host. There is no upstream table yet, so an instance cannot be scoped to one repository |
| **firewall** | packs that refuse by shape: `pipe-secret-scan`, `pipe-header-policy`, and the layer gate on contributions | a payload carrying a credential shape, a response whose CORS pair cannot hold, an extension importing authority its layer does not grant | the rule table is code, so a rule is only as good as its test. There is no packet inspection and no rate based rule |
| **classifier** | the operation taxonomy (`read`, `squashable`, `coalescible`, `serial`) and the verdict vocabulary (`HELD`, `SHAPED`, `LEAKED`, `BOUNDED`) | an event with an unknown class, and a decision with a verdict outside the vocabulary | it classifies an event's shape and its fate. Nothing here decides that a payload is a memory record, an image or a diff |
| **proxy** | it holds the credential, forwards through an injected transport, and writes the verdict before the call | an unarmed rendering, and any payload a policy pack refuses | no transport ships in this repository. The proxy is the shape, and the first real transport is the proof |
| **extensible** | five layers, three of them required, with authority granted by path and checked by reading imports | a tree with no serving layer, and a contribution that imports beyond its layer | the policy is fully extensible. The frame is not |

## Two kinds of extension, one invariant

Policy is extensible through five layers. The frame is extensible at four named hook points, and only there. Both are gated by a registry, and both keep the same invariant: nothing a contribution does can rewrite a decision after it was made, or a receipt after it was written.

The coarse surface is the five layers. A pack, an adapter, a connector, a server or a service is a contribution with a declared capability, and the authority comes from the path. That is where a policy lives.

The fine surface is the hooks. A deployment almost always wants to add something that is not policy: a metric, a log line, a trace exporter, a circuit breaker that needs to see a refusal, a kill switch. Those want to be called at the right moment and to be unable to break the record. So the frame exposes four points, each with a declared capability, and the registry is the gate:

| point | may |
|---|---|
| `beforeDecide` | observe, refuse |
| `afterDecide` | observe, refuse |
| `afterForward` | observe, refuse |
| `onRefusal` | observe |

A hook returns nothing. Not "its return value is ignored": a return value is refused with `hook_rewrite`, because a return value is how a rewrite starts. A hook is a witness with a veto. If it needs to change an outcome, that is a pack, and the pack is where the tests and the receipt live.

What stays closed is the frame's files. A layer may not ship a copy of the harness, the tiers, the refusal registry, the trace or the gate itself, and a test walks every layer to make sure. That is the difference between a frame that can be extended and a frame that can be forked: an extension is called by the frame, and a fork replaces it.

So the claim is precise. The policy is fully extensible at five layers, the frame is extensible at four named points, and neither can rewrite the record.

## The schema is the registry's, not the contribution's

A manifest describes itself. That is fine for documentation and useless as a control, because the thing being checked writes the check. So the shape lives in the registry: the operator loads a schema, and every contribution is validated against it. An unregistered schema is a refusal rather than a skip, and the publish gate validates every shipped manifest against the one the operator loaded before reading any of them.

A registry can also be loaded from a document, and loading goes through the same checks as declaring by hand, so a shipped registry cannot arrive with a grant the vocabulary does not allow. That is the seam where a registry becomes portable, and it is the one worth watching next.

## Two words that are not earned yet

Honest gaps, both already named in the coverage matrix:

- **Router without an upstream table.** A router usually knows which backend and which credential belong to a request. Here the rendering says what kind of transport, and the instance says which budget, queue, state and key. Nothing binds an instance to a repository or a host, so "route this to repo A and never to repo B" is not expressible. That is the scope bound in the matrix, and it is the next thing a real deployment will need.
- **Classifier without content.** The taxonomy is about what an event does, not what it contains. That is deliberate, because content classification is where a portable frame starts making semantic guesses about payloads it does not own. If it ever arrives it arrives as a sixth layer with its own capability, since a classifier that reads a payload is a classifier that needs the payload.

## What it is not

Not a gateway you configure with a file. The rules are code, in a layer, with a test, because a rule that lives in a config file is a rule nobody tested.

Not a sandbox. The layer model is an import allowlist checked before the module runs, and it stops accidents and lazy privilege grabs, not a determined attacker with a zero day in Node. Read it as a review gate, not a boundary: a pack you did not write runs out of process behind `worker: 1`, where the boundary is a process rather than a rule, and the scan runs as well because a refusal before the process exists is cheaper than one after it.

Not a service mesh. It knows about pipes and events, not about services, sidecars or certificates.

Not finished. The proxy has no transport in this repository yet, and rung three of the adopter ladder in [why](https://pipestruct.creadev.org/why) is unproven.

## What is in scope, in order

The shape is a CI runner, a gateway, a proxy and a throttler at once, and the order they earn is the order the problem asks for:

1. **The throttler, the cache and the receipt.** A budget per subject and per tenant, a pace that is a bucket and not a sleep, conditional requests so a 304 costs nothing, and a receipt for every decision. This is the load bearing part, it exists today, and it stays first.
2. **The gateway and the proxy.** The destination rule is already enforced (a request may not name a host). A real transport and an upstream table that binds an instance to one repository are the missing pieces.
3. **The CI runner.** A `before` that can stop a pipeline and an `after` that cannot rewrite it is real, and it is last on purpose: it creates the most traffic, needs the most privilege and touches the most surface per unit of value, so it should arrive once the first two have run under load.
