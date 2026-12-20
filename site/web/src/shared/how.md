---
title: How to adopt it
description: Write a manifest, a pipe and a README, then let the linter, the layer check, the audit and the publish stage refuse what does not hold.
nav_order: 4
---

There are four verbs and one directory. Nothing here needs a daemon, and nothing needs a network.

## 1. Write a pack

A pack is a manifest, a pipe and a README. The manifest declares the tier, the rule and the levers it uses; the pipe is the decision; the README states the rule in one paragraph so a reviewer can refuse it without reading the code. The normative shape is the packstruct SPEC v1, and the walk-through is in the docs.

## 2. Lint it

```bash
node bin/cli.mjs lint packs
```

The linter walks a tiered packs tree and exits non-zero on a broken manifest. A pack that declares a lever it does not use, or a tier it cannot hold, is refused by name rather than by line number alone.

## 3. Check the layer

```bash
node bin/cli.mjs layers .
```

The layer a module lives in decides what it may import. The check reads the source, so a contribution that imports authority its layer does not grant is refused before anything runs.

## 4. Audit a recorded run

```bash
node bin/cli.mjs audit --trace labs/trace.json
```

`audit` reads the write-ahead trace offline and checks the five properties. `replay` re-runs the same decisions against the virtual rendering, which is how a suspected rate-limit bug gets reproduced without spending a call.

## 5. Ship through the stage

A run has nine stages. This repository publishes through its own `publish/before` stage, and the gate refuses a stage that skips a required step. A `before` may refuse, a `during` may act, an `after` may only observe.

## What you do not have to write

An adapter, a connector, a server or a service. Those are the layers, and a pack that stays inside its own layer gets them from the frame. Reach for `services/` only when something has to stay alive between forwards - a refilling bucket, a half-open breaker - because a service that cannot stop is refused rather than leaked.

## Reading the receipts

Every refusal is a registered code and every decision is a trace row. The publish gate validates every shipped manifest against a schema the operator loaded, and the agent definition schema (`schemas/agent.json`) serves hosts outside the loop, so a gatekeeper definition is checkable from a machine that has never run this engine.
