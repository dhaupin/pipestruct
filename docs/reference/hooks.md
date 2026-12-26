---
title: "Hooks"
description: "The four points where the frame itself is extensible, what each one may do, and the single invariant that keeps the trace honest."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
permalink: reference/hooks
layout: default
version: 1.0.0
---

# Hooks

The five layers extend the policy. Hooks extend the frame, at four named points and nowhere else. Both are gated by a registry, and both keep the same invariant: nothing a contribution does can rewrite a decision after it was made, or a receipt after it was written.

The reason for the distinction is that most of what a deployment wants to add is not policy. It is a metric, a log line, a trace exporter, a circuit breaker that needs to see a refusal, a kill switch that has to stop a pipe mid-run. None of those want to decide anything. They want to be called at the right moment with the right context, and they want to be unable to break the record.

## The four points

| point | when it runs | what it sees | may |
|---|---|---|---|
| `beforeDecide` | after the event is normalized, before the pack runs | the event and the tier | observe, refuse |
| `afterDecide` | after the pack returns, before anything is applied | the event and the decision | observe, refuse |
| `afterForward` | after the rendering settled the event | the event, the decision and the outcome | observe, refuse |
| `onRefusal` | while a refusal leaves the frame | the refusal | observe |

A pack's hook table is read once and cached for the pack object, because `runPackHooks` used to read `pack.hooks` again at every point and a stateful getter could pass the loader's validation and answer with a different function on the next call. The same point runs for a pack's own hook table, scoped to that pack's run; a failing pack observer is swallowed the same way, so the refusal the caller sees is unchanged. `onRefusal` is the one point that cannot refuse. A refusal is already leaving, and a hook that could throw there would be a hook that can replace the reason a call was stopped, which is the one thing a record has to get right.

## The invariant

A hook returns nothing.

Not "its return value is ignored". A return value is refused with `hook_rewrite`, because a return value is how a rewrite starts, and the shape of a decision is small enough that somebody will try.

A hook is **synchronous**, and an `async` one is refused for that reason rather than for returning a value: the frame has no place to await a hook, so an async hook is not a slower hook, it is one whose work happens after the run that called it. The refusal says `returned a promise, and a hook is synchronous`, and the promise is disowned so that a hook which throws after an `await` cannot surface as an unhandled rejection and take the process down instead of stopping the pipe. The alternative is a hook that returns a different verdict and a trace that records the new one, which turns the trace from a record of what happened into a record of what a hook preferred.

The event is frozen too, to a depth of sixteen. A return value was only one door into the record: a hook that writes `event.key` or `event.payload.path` changes the key the receipt carries and the destination the effect is sent to, without returning anything at all. The normalized event is frozen before any contribution sees it, so that write throws, and `runHook` turns a throw that is not a refusal into `hook_failed` - the same fail-closed answer a hook that raises gets. A pack that rewrites the event in its own `decide` stops the run the same way. Reading the event is unaffected: a hook may hold it, log it, and compare it, and the receipt it inspects is the receipt the run records.

The decision and the outcome are frozen the same way, because they are the rest of the record. A decision carries the action that decides the effect, the reason the receipt quotes, and the merge mode nested in `extra` that decides whether two writes coalesce or squash. An outcome carries what the rendering answered: which rendering ran, what it reported, and what the trace settles. An `observe` capability that could write any of those is not an observe capability, so `assertDecision` freezes the decision where every decider crosses it, and the harness freezes the outcome before a hook sees it. In an ES module the write throws, `runHook` refuses with `hook_failed`, and the run stops; in sloppy code the write is a no-op and the record keeps the truth either way. The refusal handed to `onRefusal` is frozen for the same reason: a hook that renamed its code would be renaming the reason the caller sees.

If you need to change an outcome, that is a pack. Packs are tested, they are receipted, and they are the thing the whole design is arranged around. A hook is a witness with a veto.

## The registry is the gate

A hook attaches to a named point through a registry, and the registry is what makes the extension safe rather than the hook's good behaviour:

- the point must be one of the four, so the frame cannot grow a point by accident,
- the hook declares the capability it wants, and a capability the point does not grant is refused,
- the declaration is enforced at the call, so an observe-only hook that throws a refusal is `hook_capability` rather than a veto,
- an id can appear once per point, so a duplicate cannot shadow a registration,
- a point holds at most eight, because fifty hooks at one point is not a policy, it is a debugging session that shipped.

A capability that is not a string is named through `show`, so a `Symbol` in the list is `hook_capability` rather than a `TypeError` out of the sentence that explains it.

```js
import { CAPABILITY, HOOK, createHooks } from 'pipestruct';

const hooks = createHooks()
  // The body returns nothing on purpose: a hook that returns a value is
  // refused as a rewrite, and `() => count(...)` returns whatever count does.
  .register({ point: HOOK.AFTER_DECIDE, id: 'metrics', fn: ({ decided }) => { count(decided.verdict); } })
  .register({
    point: HOOK.BEFORE_DECIDE,
    id: 'kill-switch',
    may: [CAPABILITY.OBSERVE, CAPABILITY.REFUSE],
    fn: ({ event }) => {
      if (frozen(event)) refuse('revoked', event.id);
    },
  });

runPipe({ pack, events, rendering, hooks });
```

A pipe with no hooks is unchanged: `hooks` defaults to null, the frame does not call anything, and the receipts are identical.

A mash reads a member once: its `id`, `decide`, `appliesTo` and hook table are copied when the mash is built, so a stateful getter or a prototype cannot answer one thing at the gate and another when a decision is made. A member's `appliesTo` is called, not only read: a throw there is `bad_mash` unless the member threw a refusal, which keeps its own code. Its `decide` is the same: a throw is `bad_mash`, while a refusal is the member's own answer and stops the mash. The hook table it uses is the copy `packHooks` validated, never the member's table again. A mash runs its members' hooks in member order at each point, and each one answers to the same rules: a return value is `hook_rewrite`, a promise is refused for being a promise and disowned so its rejection cannot take the process down, and a throw that is not a refusal is `hook_failed`. All three name the member rather than the mash, because a mash called `mash(a+b)` sends the reader to two files. The mash calls the same `callHook` the registry and the pack runner call, so the three cannot answer one return two ways.

## What a hook cannot do

- change a decision, a receipt or the trace,
- add a point, or register at a point that does not exist,
- take a capability its point does not grant, including stopping the pipe with a refusal when it only registered to observe,
- survive a failure. A hook that throws something other than a refusal fails closed with `hook_failed`, because an observer that breaks silently is an observer you cannot rely on. A pack hook table that cannot be read at all, because a getter or a Proxy throws while the table is enumerated, is `hook_capability` before the first event; a table whose point read throws later is `hook_failed`. The one exception is `onRefusal`, where a failing observer is swallowed so the original refusal is what the caller sees.

## Refusals

| code | meaning |
|---|---|
| `unknown_hook` | a hook names a point outside the four |
| `hook_capability` | a hook asks for a capability its point does not grant, an observe-only hook throws a refusal, or a pack hook table cannot be read |
| `hook_rewrite` | a hook returned a value, or returned a promise because it was `async` |
| `hook_capacity` | a point already holds its maximum |
| `duplicate_hook` | an id is registered twice at one point |
| `hook_failed` | a hook threw something that was not a refusal |

## The line between a hook and a pack

A pack answers "what should happen to this event". A hook answers "who needs to know". If the answer to a design question is "and then it changes the decision", it is a pack. If the answer is "and then it records that it happened", it is a hook. The frame is arranged so that the first is extensible in five layers and the second in four points, and neither can become the other.
