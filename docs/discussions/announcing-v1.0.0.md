---
permalink: discussions/announcing-v1.0.0/
layout: default
title: Announcing pipestruct v1.0.0
description: pipestruct v1.0.0 names the surface it will not move, receipts one action over many calls, and turns the first walk through the docs into a path a new user can follow.
version: 1.0.0
---

# Announcing pipestruct v1.0.0

pipestruct is the engine an extension calls when it needs something dangerous done: the frame holds the credential and the socket, the extension holds an intent. v1.0.0 is the release that says what will not move, and then makes the first five minutes usable.

This post describes 1.0.0, which is on the registry as `latest`. The `v1.0.0` tag published it through the OIDC trusted publisher and cut the GitHub release.

## The stable surface

A 1.0.0 tag is a promise. `docs/reference/stable-surface.md` turns that promise into a list: the package entry points, the CLI verbs and exit codes, the verdicts and actions, the four operation classes, the nine stages, the refusal codes, the trace shape, the four record kinds, the agent front matter, the pack surface, the worker wire, the dialect manifest, the ledger schema and the pipe contract.

Within 1.x a change is additive. A release may add a verb, a refusal code, a record kind or a field on an object the page marks open. It may not remove an entry point, rename a verb, reuse a refusal code, change the meaning of a decision, or narrow the pack allowlist. A breaking change is 2.0.0 after a deprecation that names its removal version.

The page also says what is not API: the example packs, the landing, the WordPress plugin, `labs/` and the test fixtures. A port is a peer, not a copy; each one declares its own coverage in `dialect.json`, and what they share is receipt parity.

## One action over many calls

An agent's logical action can become dozens of tool calls, and forty receipts that never say they were one action are forty unrelated runs to an auditor. `pipestruct fanout --action <id> <trace.json>...` writes a `.this` `fanout` record whose body names every attempt by the hash of its trace, and whose `meta.action` is the most severe any attempt reached.

The action id must name the action, not the attempt. The engine refuses an action with no attempt and an id that is not a simple token, and it says plainly what it cannot check: that two traces are the same action is the caller's claim.

## A cancellation on a real provider

A coalescible rule can declare `abort`, which turns a superseded write into a cancellation the caller must perform. The shipped `openai-agents` provider now uses it on `POST /v1/chat/completions` with a named conversation: a newer turn cancels the one still streaming. A completion without a conversation stays serial, because two unnamed completions are two charges.

That one route carrying two classes needed `rule.when`: a predicate that decides whether a rule applies, returns exactly `true` or falls through, and is refused as `bad_manifest` when it is not a function.

## The first five minutes

The engine was documented for someone who already knew what a pack was, a trace was, and where the six packs lived. v1.0.0 adds the on-ramp:

- **Start here** installs the package, runs a shipped pack, reads the receipt, and ends with a pack the reader wrote.
- **Recipes** applies the same frame to eight tasks: pace a serial API, refuse a secret, make a read conditional, add a header policy, defer instead of drop, receipt one action over many calls, validate an agent definition, and prove that nothing dials.
- **FAQ** answers the questions a new user asks, including whether it dials, why a receipt, and how the ports relate.
- The docs home now begins with a first run and a path for each kind of reader, and the README begins with the same 60 seconds instead of the philosophy.

Every command in those pages was run against the installed package before it landed. The six shipped packs now carry a README that states their rule, so the docs' claim that every pack carries one is true.

## The entry is an ES module

The walk found a trap the docs had taught: a `.js` entry in a CommonJS project throws a `SyntaxError` out of the import, and the CLI could only report it as an engine bug (exit 70) on a file the caller named. The loader checks the entry now and refuses with `bad_manifest` and the fix: name it `.mjs`, or set `"type": "module"` in the nearest `package.json`. The same guard runs in the parent before a worker is spawned.

That is the shape this project keeps finding: a rule that held at one door and nowhere else. The docs now teach the `.mjs` form, and the guard holds the door anyway.

## Fixed

- An `origin` built from an `--events` path that is a directory or not valid JSON threw `EISDIR` or a `SyntaxError` from a bare read. It reads through `readJsonFile` now and refuses `bad_event` with the reason.
- The dependency pins moved to `actions/checkout` 7.0.1 and `actions/setup-node` 7.2.0, the pair `publish.yml` has already run, and the docs lane moved to freestruct 1.6.0.

## Verification

The full battery, the docs gates, the layer gates, `coreforge publish declare --check` and `npm publish --dry-run` are green on this tree. The full list is in [CHANGELOG.md](https://github.com/dhaupin/pipestruct/blob/main/CHANGELOG.md).
