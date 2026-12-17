---
title: "What it is"
description: "Five roles, the mechanism behind each one, and the one thing that is deliberately not extensible. Read this before the contract."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 2
permalink: /reference/what-it-is
layout: default
version: 0.1.0
---

# What it is

A portable chokepoint that holds the credential, decides what may happen to a call, and leaves a receipt for the decision. It sits between a tool and the network, so it sees every call regardless of which tool made it.

It is part router, part firewall, part classifier and part proxy, and the policy is fully extensible. Each of those words is earned by a mechanism that is in this repository, and each has a limit worth stating before someone assumes more than it does.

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

## Two words that are not earned yet

Honest gaps, both already named in the coverage matrix:

- **Router without an upstream table.** A router usually knows which backend and which credential belong to a request. Here the rendering says what kind of transport, and the instance says which budget, queue, state and key. Nothing binds an instance to a repository or a host, so "route this to repo A and never to repo B" is not expressible. That is the scope bound in the matrix, and it is the next thing a real deployment will need.
- **Classifier without content.** The taxonomy is about what an event does, not what it contains. That is deliberate, because content classification is where a portable frame starts making semantic guesses about payloads it does not own. If it ever arrives it arrives as a sixth layer with its own capability, since a classifier that reads a payload is a classifier that needs the payload.

## What it is not

Not a gateway you configure with a file. The rules are code, in a layer, with a test, because a rule that lives in a config file is a rule nobody tested.

Not a sandbox. The layer model is an import allowlist checked before the module runs, and it stops accidents and lazy privilege grabs, not a determined attacker with a zero day in Node.

Not a service mesh. It knows about pipes and events, not about services, sidecars or certificates.

Not finished. The proxy has no transport in this repository yet, and rung three of the adopter ladder in [why.md](../../labs/why.md) is unproven.
