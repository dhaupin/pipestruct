---
title: What ships
description: Packs as the extension surface, five layers that cap what a module may hold, four levers, five renderings, nine stages and a closed refusal registry.
nav_order: 3
---

Most extensions are a pack, and a pack is three files: a manifest per the packstruct spec, a pipe, and a README that states the rule. You do not need to write an adapter, a connector, a server or a service. Packs live in `packs/public`, declare their tier, and may carry hooks, so a pack is where most policy and most observation ends up.

## The five layers

The layer a module lives in decides what it may do: `packs/`, `adapters/`, `connectors/`, `srv/` and `services/`. `pipestruct layers` refuses an extension that imports authority its layer does not grant, and it reads the source rather than importing it, so the check cannot be talked into running the code it is grading.

## The four levers

Budget, coalesce, squash and pace. They are pure functions over a fixed list of events, which is what makes the properties testable without a clock and without a socket.

A subject has a limit and a call spends its weight. A coalescible rule may declare `abort`, and then a superseded write is a cancellation the caller has to perform, because a streamed generation that lost is still arriving and still billed. A full budget row defers for exactly one window and never drops the work, and the table refuses at its cap rather than evicting a row.

## The five renderings

`virtual`, `file`, `srv`, `http` and `forge`. The first three never dial. The last two refuse while unarmed, and refuse again when armed without an injected transport, so nothing in this repository can reach the network by accident.

## The nine stages

Before, during and after, around three lifecycles: `ci`, `publish` and `request`. A `before` may refuse, a `during` may act, an `after` may only observe. A gate that skips a required step is refused, and this repository publishes through its own `publish/before` stage.

## The registry and the traveler

Nothing runs under the global registry without a traveler. A traveler holds a permission and an object together, its layer caps what it may ever hold, and `admin` belongs to no layer. A schema is loaded by the operator before any manifest is read, so an extension is checked against a shape it did not get to write.

## The trace

The write-ahead trace records the decision before the action. `audit` reads a recorded trace offline and checks the five properties. `replay` re-runs the recorded decisions against the virtual rendering, so a run is reproducible without spending a call.

## The four tiers

`local`, `private`, `staging` and `public`. A tier never widens without a grant, and `staging` publishes its receipts while being unable to dial.

## What is shipped as code

Six packs exercise the frame: `pipe-conditional-cache`, `pipe-write-coalesce`, `pipe-tree-squash`, `pipe-mutative-pace`, `pipe-header-policy` and `pipe-secret-scan`. Two gates refuse a policy or an extension that breaks the contract: the SPEC v1 manifest lint and the layer check. The classifier is an engine, not a GitHub function: what a write is comes down to four classes - read, serial, coalescible, squashable - and an unrecognised write is always serial, a default that is not configurable.
