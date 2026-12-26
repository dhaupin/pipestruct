---
title: "Stages"
description: "Before, during and after around CI, a publish and a request. A gate that can refuse, an act that can dial, and a witness that cannot change what already happened."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
permalink: reference/stages
layout: default
version: 1.0.0
---

# Stages

A pipe wraps an event. A stage wraps a lifecycle: the before, the during and the after of something that happens once, like a CI run, a publish, or a request to a service such as `acme/coreforge`.

Nine stages, three lifecycles by three phases:

| | before | during | after |
|---|---|---|---|
| **ci** | may decide | may decide, may dial | observe |
| **publish** | may decide | may decide, may dial | observe |
| **request** | may decide | may decide, may dial | observe |

The asymmetry is the design. A `before` decides, because a gate that cannot refuse is a formality. A `during` acts, which is where a connector dials. An `after` only observes, because a post-phase that can decide is a post-phase that can rewrite history, and the one thing an after knows for certain is that the thing already happened.

The same three rules hold for all three lifecycles, and `test/stages.test.mjs` asserts them over the matrix rather than trusting the table above. A `before` never dials: a gate that has already acted has nothing left to refuse. A `during` always may. An `after` is observe and nothing else.

A `before` step that needs to know whether a dial would be allowed asks the fabric with `may`, which is a question about a grant rather than the exercise of one. That is how a request scope check reads the connector's reach without spending it.

## A gate that skips a step is not a gate

Steps are declared, and a stage declares which ones are required. If the stage finishes without running a required step, it refuses with `stage_incomplete`. That closes the most common way a gate stops working: someone deletes the check, the stage still reports success, and nobody notices until the thing it was guarding goes wrong.

```console
$ pipestruct stage publish before
{ "ok": true, "stage": "publish/before", "gate": true,
  "steps": ["layers", "packs"],
  "receipts": [
    { "stage": "publish/before", "step": "layers", "ok": true },
    { "stage": "publish/before", "step": "packs",  "ok": true } ] }
```

This repository publishes through that command. It is in `prepublishOnly`, so the gate the repo ships is the gate the repo passes.

## A step returns nothing

The same rule as a hook, for the same reason: a return value is how a rewrite starts. A step either completed or it refused, and either way the receipt says so. A step that throws a `PipeRefusal` stops the stage, and the stage refusal names both the step and the reason:

```text
pipestruct_stage_refused: publish/before stopped at secrets: secret_in_payload (packs/x: github_token at payload.token)
```

One line, which step, why it stopped.

## A stage is run by a cast

No single layer holds both `decide` and `dial`. A pack decides and cannot dial; a connector dials and cannot decide. So a stage that both decides and dials is run by a cast of travelers, one per layer, and each keeps its own layer's cap. It is the same shape as a tenant: one group membership, several travelers, one authority per layer.

```js
const before = createStage({
  lifecycle: 'request',
  phase: 'before',
  fabric,
  travelers: [packTraveler, connector],
});

before.step({ id: 'scope', fn: () => { connector.assert('dial', 'repo:acme/coreforge'); } });
before.step({ id: 'budget', fn: () => { /* the pack's own budget check */ } });
before.done();
```

Each traveler must be granted `observe` on `stage:<lifecycle>/<phase>`, and a gate's cast must hold `decide` somewhere in it. A stage is an object like any other, so the registry decides who may run one at all.

## What a stage refuses

| code | meaning |
|---|---|
| `unknown_stage` | a lifecycle or phase outside the nine, or a malformed step |
| `stage_refused` | a step refused, so the stage stopped and names the step |
| `stage_incomplete` | a required step never ran |
| `stage_rewrite` | a step returned a value |

## The matrix bites where the acting happens

The permission table is a declaration until something consults it at the point of action. A step is therefore handed a **narrowed traveler**, not the one the stage was built with:

- `permissions` holds only what the stage allows, so an `after` step's traveler does not claim `dial`;
- `may(permission)` answers the matrix first, so a probe gets the truth rather than the grant;
- `assert(permission)` refuses with `stage_refused` and names the phase's duty ("an after stage only observes"), rather than passing the question to a traveler that would have said yes.

The narrowing is a refusal, not a trim. A trimmed traveler looks like a granted one, and the defect it hides is exactly the one the nine stages exist to prevent: a post-phase that can still act.

A pipe is a request, so it runs inside a request stage or it does not run:

```js
const stage = createStage({ lifecycle: LIFECYCLE.REQUEST, phase: PHASE.DURING, fabric, travelers: [decider, dialer] });
const result = runPipe({ pack, events, rendering, stage });   // the stage's narrowed traveler acts
```

`runPipe` refuses a `ci` or `publish` stage by name (`unknown_stage`) and refuses `request/after` (`stage_refused`), because a pipe decides and an after stage only observes. `request/before` is legal: it is where a gate refuses before anything is sent, so a dialing rendering is refused there with `stage_refused` and the dial belongs in `request/during`; a virtual rendering is still allowed. The stage's narrowed traveler is the one `runPipe` uses, even when the caller also passes a traveler, so a receipt cannot name a traveler the stage never narrowed. A lifecycle, phase or rendering name that cannot be printed is named through the same safe formatter, so a `Symbol` is `unknown_stage` or `staging_dials` rather than a `TypeError` out of the refusal.

## What a stage is not

Not a scheduler. It does not run itself, it does not know when CI starts, and it does not poll. Something else decides that a lifecycle is beginning and calls the stage.

A stage's receipts are sealed at the moment they are recorded. `done()` and `receipts()` return frozen copies, and each receipt is frozen, so a caller cannot rewrite what the stage observed after the fact. A narrowed traveler also copies the groups and objects it advertises, because keeping the member's array let the handle's declared authority change after the stage was built. Not persistent. The receipts live in memory for the length of the call. Writing them somewhere durable is the trace question, and the trace is already the format to write.

Not a replacement for the pipeline. It is the envelope around a pipeline that makes the before able to stop it and the after unable to change it.
