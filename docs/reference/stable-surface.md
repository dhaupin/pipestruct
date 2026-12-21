---
title: "The stable surface: what 1.0.0 freezes"
description: "The public contract of pipestruct 1.0.0: the entry points, verbs, vocabularies, records and wires a consumer may build on, and the rules for changing them."
author: "Creadev.org"
lang: "en"
date: 2026-12-21
last_modified_at: 2026-12-21
nav_order: 14
permalink: reference/stable-surface
layout: default
version: 1.0.0
---

# The stable surface: what 1.0.0 freezes

A 1.0.0 tag is a promise: the things a consumer builds on will not move without a major version. This page says exactly what that promise covers, so "stable" is a list rather than a mood.

## The promise

Within 1.x a change is additive. A release may add a verb, a registered refusal code, a record kind, a provider, or a field on an object this page marks open. A release may not remove an entry point, rename a verb, reuse a refusal code, change the meaning of a decision, or narrow the pack allowlist. Those are major changes, and a major change gets a deprecation first: a minor release that emits a named warning and keeps the old path working until the removal version it names.

`npm run version:set` writes every copy of the version, and `npm run version:check` refuses a tree where any pair disagrees, so a release cannot ship half of a version.

## What is frozen

| Surface | Written in | What 1.x may do |
| --- | --- | --- |
| Package entry points | `package.json` `main`, `exports`, `bin` | add an export; never remove or repoint one |
| CLI verbs and flags | `bin/cli.mjs`, `docs/reference/runtime.md` | add a verb or an optional flag; no flag changes meaning |
| Exit codes | `0` held, `1` finding, `2` refusal, `70` engine error | fixed |
| Verdicts | `VERDICT` in `src/contract.mjs` | fixed, plus the two non-verdicts `skipped` and `unreadable` |
| Actions | `ACTION` in `src/contract.mjs` | fixed |
| Operation classes | `OP_CLASS` in `src/contract.mjs` | fixed |
| The nine stages | `src/stages.mjs`, `spec/SPEC.md` | fixed |
| Refusal codes | `spec/refusals.json` | add; never remove and never reuse |
| The trace shape | `spec/trace.md`, `src/trace.mjs` | add an optional key; no key changes meaning |
| `.this` records | `schemas/record.json` (`receipt`, `origin`, `recipe`, `fanout`) | add a kind or a body key; the four record shapes and their meta tables stay |
| The agent front matter | `schemas/agent.json`, `spec/agent-tools.json` | add a tool or an optional key |
| The pack surface | `spec/pack-surface.md` | the allowlist may shrink only in a major |
| The worker wire | `spec/worker.md` | add a message; the decision shape is fixed |
| The dialect manifest | `ports/*/dialect.json` | add a key with a default |
| The ledger document | `src/ledger.mjs` schema 2 | add a key; the subject and claim row keys are fixed |
| The pipe contract | `spec/SPEC.md` v1 | the decision vocabulary and the settle order are fixed |

## What is not frozen

The example packs (`packs/public/`), the landing (`web/`), the WordPress plugin (`ports/php/wordpress/`), `labs/` and the test fixtures are samples and records, not API. They may change in any release.

A `src/` module that no entry point exports is free to move. The entry points in `package.json` are the promise, not the file layout behind them.

A port is a peer, not a copy. The Python and PHP ports declare their own coverage in `dialect.json`, and a module a dialect declines to port is a promise of neither. What they share is receipt parity: a run in any implementation produces the same receipt for the same case.

## How the surface is checked

- `npm test` holds the conformance cases and the property suite.
- `npm run version:check` refuses a version that disagrees with itself; `npm run lint:core` and `lint:layers` hold the dependency direction.
- `test/record-schema.test.mjs`, `test/agent-schema.test.mjs`, `test/dialect.test.mjs` and `test/packstruct.test.mjs` are the readers of the published schemas, so a schema and its validator cannot drift.
- `npx monoforge doctor .` and the docs gates are the release floor.

## What 1.0.0 does not promise

A version is a promise about the code, not about a registry's availability. The first 1.0.0 publish is the first trusted publisher cut, so it depends on the npm side of that lane. The code and the receipts do not.
