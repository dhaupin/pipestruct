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

## The rule that makes extensibility safe

The policy is extensible. The frame is not.

That is one decision, and everything else follows from it. These are closed to contributions:

- the harness that applies a decision and writes the trace entry,
- the tier assertions that stop a tier widening without a grant,
- the refusal registry, where an unregistered code is itself a refusal,
- the trace format that makes an audit a reading rather than a reconstruction,
- the layer gate that decides what a contribution may import.

If any of those could be replaced by a contribution, then the thing being gated could be replaced by the thing it is gating. A frame that lets a pack rewrite the audit is a frame whose audit means nothing, and the receipt is the only part of this that is worth anything later.

So the extension surface is five named layers with a capability each, and the surface of the frame itself is zero. "Fully extensible" means fully extensible at the five points, which is a smaller claim than it sounds and a stronger one than it looks.

## Two words that are not earned yet

Honest gaps, both already named in the coverage matrix:

- **Router without an upstream table.** A router usually knows which backend and which credential belong to a request. Here the rendering says what kind of transport, and the instance says which budget, queue, state and key. Nothing binds an instance to a repository or a host, so "route this to repo A and never to repo B" is not expressible. That is the scope bound in the matrix, and it is the next thing a real deployment will need.
- **Classifier without content.** The taxonomy is about what an event does, not what it contains. That is deliberate, because content classification is where a portable frame starts making semantic guesses about payloads it does not own. If it ever arrives it arrives as a sixth layer with its own capability, since a classifier that reads a payload is a classifier that needs the payload.

## What it is not

Not a gateway you configure with a file. The rules are code, in a layer, with a test, because a rule that lives in a config file is a rule nobody tested.

Not a sandbox. The layer model is an import allowlist checked before the module runs, and it stops accidents and lazy privilege grabs, not a determined attacker with a zero day in Node.

Not a service mesh. It knows about pipes and events, not about services, sidecars or certificates.

Not finished. The proxy has no transport in this repository yet, and rung three of the adopter ladder in [why.md](../../labs/why.md) is unproven.
