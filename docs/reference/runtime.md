---
title: "The runtime"
description: "The core is the runtime and it imports no layer. Extensions run inline or out of process, gated by the registry before the process exists and initialized with a role they may not declare for themselves."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
permalink: reference/runtime
layout: default
version: 1.1.0
---

# The runtime

The core is the runtime: the contract, the levers, the budget, the trace, the renderings and the settle loop. It knows nothing about any extension.

```console
$ pipestruct core .
{ "ok": true, "verb": "core", "findings": [] }
```

That command reads `src/` and refuses if any core file imports from `packs/`, `adapters/`, `connectors/`, `srv/` or `services/`. The boundary runs both ways: a layer may import the core, and the core may never import a layer. A core that reached into a pack is a runtime that cannot be released without the pack, which is how a frame stops being an engine.

## One pluggable step

A run has exactly one step the core does not own: `decide`. Everything else is the core's, in this order.

| step | who owns it |
|---|---|
| normalize the event | core |
| `beforeDecide` hooks | registry and pack |
| **decide** | **the extension** |
| `afterDecide` hooks | registry and pack |
| plan the trace entry | core |
| settle: merge, defer, forward, drop | core |
| budget | core |
| `afterForward` hooks | registry and pack |
| receipt | core |

Because `decide` is a function, not an assumption about a language, it can be supplied from anywhere. In process it is the pack's own method. Out of process it is a pull from a sandboxed worker.

## A budget that survives the restart

The budget is a count, and a count in memory is refunded by every restart. That is fine for a test and wrong for a quota, because the cheapest way to get more calls than you paid for is to crash.

`createLedgerBudget` takes the same shape as `createBudget` and reads its starting count from a ledger:

```js
import { createFileLedger, createLedgerBudget } from 'pipestruct';

const budget = createLedgerBudget({ limit: 100, ledger: createFileLedger('.pipestruct/budget.json') });
```

The `run` verb takes the same thing as a flag, so a quota can outlive the process that spends it:

```console
$ pipestruct run --pack packs/public/pipe-write-coalesce --events events.json --budget 100 --ledger .pipestruct/budget.json
```

The rules make it fail closed rather than open:

- A ledger that cannot be read is not a fresh ledger. A missing file reads as zero spent, because that is a first run; a missing directory is created on first use, and a directory that cannot be created refuses with `pipestruct_ledger_unwritable`. A file that will not parse, or one whose `schemaVersion` is not the one this engine writes, refuses with `pipestruct_ledger_corrupt`. A file that is not a regular file refuses the same way, so a FIFO or a device named as a ledger cannot park the process.
- A spend is written before it is counted. If the write fails, the call is refused with `pipestruct_ledger_unwritable` instead of being counted in memory and repeated by the next process.
- The write is a temp file and a rename, so a crash mid-write leaves the previous count rather than a half-written file that the next start would read as corrupt. The temp path carries the process id and a random suffix, because two runs can share one ledger and a fixed `.tmp` is a file they take turns tearing in half.
- A spend is a positive whole number of calls. A negative count is a refund and a fractional one is a guess, and the file records a count, so either would write a ledger the next read refuses as corrupt. Both are refused with `pipestruct_bad_spend` before anything is written.
- Two runs that share a ledger share the count. The spend is a transaction: the file is locked, the count is re-read inside the lock, and the write happens before the lock is released, so ten matrix jobs holding `--budget 100` against one ledger make 100 calls and not 1000. The lock is `<ledger>.lock` beside the file, and it is a lock on the count rather than on the run.
- A lock left by a run that died is broken after five seconds, because a lock nobody may break is a ledger bricked by one crash. A lock that outlasts a two second wait refuses with `pipestruct_ledger_busy` rather than spending against a count nobody read.
- `remaining` and `exhausted` are the count this process last saw. They are the right answer for a single writer and a stale one for a shared ledger; the spend itself is never stale, because it re-reads. The budget is handed to every pack, so this is a door extension code can knock on: a pack that called `spend(-1000)` could otherwise run the pipe for free, which is the one thing the budget exists to prevent. The budget a pack sees is a frozen view: it can spend, and it cannot replace `spend` or `limit` with a method that answers `true`. The Python and PHP ports hand their packs a `BudgetView` with the same rule.

A limit lowered under an already-spent ledger reads as exhausted, not as a refusal: the quota did not get smaller by accident, and the calls that already happened did happen.

## Running a pack out of process

```js
import { runWorker } from 'pipestruct';

const { receipts, trace } = runWorker({
  packDir: 'packs/public/pipe-secret-scan',
  events,
  rendering,
  budget,
  fabric,
  traveler,
});
```

The parent reads the manifest, gates the registry, and only then starts a process. That order is the whole point: a pack the registry does not allow never gets a process, so it never gets to run code that could ask for anything.

The child is handed an init message and then events:

```json
{"kind":"init","role":"packs","permissions":["observe","decide"]}
{"kind":"event","event":{...}}
```

It checks the role and the rules before it imports anything. A worker initialized for `srv`, or for a rule set without `decide`, refuses with `worker_role` and exits. A role is something the frame declares, not something an extension claims.

## What the sandbox does not get

The child receives events and nothing else. No state, no budget, no trace, no rendering, no credential, no fabric. There is a test for that which asks the pack whether `state`, `budget`, `trace` or `at` are in its context, and fails if any of them are.

So a pack that goes wrong can only go wrong about what it decided. It cannot overspend a budget it cannot see, cannot forge a trace entry it cannot reach, and cannot send anything itself because there is no rendering in its process.

The boundary enforces the contract on the way back:

| what comes back | what happens |
|---|---|
| a verdict and action in the vocabulary | settled by the core |
| a refusal | propagated with the pack's own code |
| anything else, including a decision count that does not match the event count | `worker_protocol`, before anything is settled |
| a fault in `appliesTo`, not a refusal | `worker_failed`, naming the pack and the predicate |
| an id other than the manifest name, a non-string id or an empty id | `worker_mismatch` |
| no answer within the timeout | `worker_timeout`, and the process is killed |
| a wire version other than 1 | `worker_protocol` |

## A decider in another language

The same boundary carries a pack whose `decide` is not JavaScript. `spec/worker.md` is the wire, and the shape is the same: one event in, one decision out, everything consequential settled here.

A pack directory names its child in `worker.json`, beside `pack.json`:

```json
{ "command": ["python3", "worker.py"], "label": "rules.json" }
```

The spec is read through the same bounded regular-file door, so a device or a FIFO named as `worker.json` is `pipestruct_bad_manifest` rather than a read that never returns. `command` is argv rather than a shell string, so there is nothing to quote and nothing to escape, and it runs with the pack directory as its working directory. `label` is optional, resolved against the pack directory, and opaque to this engine: the child decides whether it is a module path, a directory or an environment name. A label that leaves the pack directory, by `..`, by an absolute path or by a symlink, is `bad_manifest`, because the pack directory is the unit of trust. `pack.json` still names the pipe, so the registry gate and the id check are the same as they are for a JavaScript pack.

The receipt is the proof. `test/worker-wire.test.mjs` runs a Python decider through this engine and compares the receipts with an in-process run, field for field, which is what makes "the pack may live elsewhere" a claim instead of a hope.

The manifest still declares `entry`, and the entry stays required, relative, inside the pack and a regular file. The `worker` profile (packstruct 1.4.0, SPEC v1.5.0 row 11) names that entry as a host-native program rather than an ES module: `packstruct lint` reports `entry-foreign` as a warning, and `--deep` does not import it. `packs/public/pipe-python-rules` is the shipped instance, and `test/worker-wire.test.mjs` runs it through this engine and compares its receipts with the table in process.

`replay` reads the same file, so a trace recorded from a foreign pack replays through the same child and the determinism claim covers the wire. The comparison is the whole decision, not only the action, because a changed reason or key is the disagreement a replay exists to catch.

A trace path is checked with `lstat` before the run, so a symlink to a file, or a dangling one, is refused before the first event rather than after the calls. A worker timeout is a positive number of milliseconds, because zero disables the deadline. A control file is held to the same rule: a pack manifest, worker spec, traveler, agent definition, ledger or recipe manifest is read with `noFollow`, so a link is refused even when it resolves. Presence is checked with `lstat`, so a dangling `worker.json` is a refusal rather than an absent file that lets the pack run in process. `O_NOFOLLOW` makes that atomic where Node exposes it; an `lstat` precheck makes the same refusal where it does not, and the remaining race is named rather than hidden. An event or trace file may be a link, because it is data the caller chose. A `package.json` beside a pack entry is a control file too, because it decides how Node reads the entry. A worker child does not inherit the parent environment: it receives only its runtime's path and home, locale, temporary directory and the Windows system names. A transport response is a shape at both doors: a status from 100 to 599 and headers as an object or null, on a write as well as a read. A worker event list is copied before it is read, so a throwing length or index trap is `bad_event`. The Python child rejects `NaN` and `Infinity` because they are not JSON, and it reports a decision it cannot serialize as `worker_protocol` rather than emitting a value the parent cannot parse. A worker child writes each line synchronously before it exits, so a refusal is not left in a queued stdout buffer.

## The honest limit

This is a capability boundary, not a memory sandbox. The child is another Node process under the same user, so it can read what that user can read. What it cannot do is reach the frame's state, budget, trace or rendering, because none of those are in its process and none of them are in the protocol.

Saying that plainly matters more than claiming isolation. A capability boundary is enforceable and testable, which is why it is here. A memory sandbox is an operating-system feature and a deployment decision, and it belongs to whoever runs the frame.

## Why the separation is the release story

The core has no runtime dependencies, no knowledge of any extension, and one pluggable step. That is what makes it portable in the only sense that matters: a port has to implement the contract and the settle loop, and it inherits the extension surface for free.

| ecosystem | what ships |
|---|---|
| npm | this package: the core, the levers, the trace, the gates |
| pypi | the same contract and settle loop, speaking the same refusal codes |
| crates | the same, for a host that wants the frame in process |

The extension protocol is JSONL over stdio, not a language API. So a pack written in one ecosystem can run under a frame in another, and a port does not have to re-implement the sandbox to keep the same boundary.

## Why the separation is also the performance story

The hot path has no extension code in it. A pipe that decides inline costs one function call per event, and the levers, budget and trace are untouched by anything a contributor wrote.

An extension that needs isolation pays a process boundary and gets it per pack rather than per frame. That is a choice the operator makes per pack, which is the right place for it: most packs are policy and belong inline, and the ones that touch something dangerous belong in their own process.
