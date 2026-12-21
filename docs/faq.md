---
title: "FAQ"
description: "Short answers to the questions a new user asks: is it a proxy, does it dial, why a receipt, what happens when a budget runs out, and how the ports relate."
author: "Creadev.org"
lang: "en"
date: 2026-12-21
last_modified_at: 2026-12-21
nav_order: 16
permalink: faq
layout: default
version: 1.0.0
---

# FAQ

## What is pipestruct, in one sentence?

A broker for privileged operations: your code asks a pipe to do one dangerous thing, the pipe decides, the frame holds the credential and the socket, and every answer is a receipt.

## Is it a proxy or an HTTP client?

Neither. It is the decision layer in front of a call. The `http` and `forge` renderings are shapes that need a transport you inject; no client, no socket and no retry loop ships here. That is why the default rendering is `virtual`: a decision can be recorded without anything leaving the process.

## Does it make network calls?

Not on its own. The `http` and `forge` renderings refuse while unarmed, refuse again when armed without an injected transport, and a `staging` run refuses to dial at all. The shipped packs decide; they never dial. See [Prove nothing dials](/pipestruct/recipes#prove-nothing-dials).

## Why a receipt instead of a log line?

A log line is written when someone remembers. A receipt is written before the effect, exactly once per decision, and it names the verdict, the action, the reason, the outcome and the row that spent the call. `pipestruct audit` reads one offline and checks it against the five properties, so a receipt is evidence rather than a summary. [Records](/pipestruct/reference/records) has the shapes.

## Do I have to write an adapter, a connector, a server or a service?

No. Most extensions are a pack: a manifest and an entry module, plus a README that states the rule. A pack cannot dial, hold a clock or keep state between runs, so the layers above it exist for the cases that need those. [Writing a pack](/pipestruct/reference/writing-a-pack) has the three files and the import rule.

## How is it different from a rate limiter or a queue?

A rate limiter counts calls and a queue holds work. A pipe decides what the call is first: a read, a serial operation, a coalescible write or a squashable one. The class decides whether two calls can become one, whether a loser can be cancelled, and whose budget the call spends. The four levers (budget, coalesce, squash and pace) are pure functions over the event list, which is what makes the behavior testable without a clock or a socket.

## What happens when a budget runs out?

The call is deferred for one window and queued. It is never dropped silently. An event that ages out of the queue is a finding, not a deletion. Add `--ledger <file>` and the count survives the process, so a restart cannot refund a quota. [The runtime](/pipestruct/reference/runtime) has the fail-closed rules.

## What happens when the service says slow down?

A `Retry-After` or `X-Poll-Interval` becomes the wait, with a one hour ceiling. The classifier's `backoffFromHeaders` reads both the delta-seconds and the HTTP-date form, and the pace pack obeys the header over its local interval. The wait is recorded, so a receipt says why a call was late.

## Can I use it from Python or PHP?

Yes. The Python and PHP ports are peers, held to receipt parity by the same conformance cases. They run table packs (rules as data) and the Python port also speaks the worker wire, so a JavaScript pack can decide out of process. [Run it](/pipestruct/guides) has the three host guides, and [the dialect manifest](/pipestruct/reference/stable-surface) says what each port covers.

## Does it store my credentials?

The engine never derives or stores a secret. A provider declares the subject kind (token, account, channel, address, session) and the caller supplies the value at the door that uses it. A tenant handle carries an id and a fingerprint, never the token, so it can go in a receipt. The connector checks the value before it writes an `Authorization` header.

## What is the difference between a tier and a layer?

A tier is a disclosure claim: `local`, `private`, `staging` or `public`, and a tier never widens without a grant. A layer is a privilege level inside one engine: `packs/`, `adapters/`, `connectors/`, `srv/` and `services/`. A pack is the lowest rung and the only one most extensions need.

## What is `staging`?

The tier that publishes its receipts while being unable to dial. It is the default tier for a run, which is why a first run can show a decision without a network. Asking `staging` for `http` or `forge` is `staging_dials`.

## What is `.this`?

A record format, not a pipestruct concept. A run is three records about one body: a `receipt` (what happened), an `origin` (what forged it) and a `recipe` (the pack and engine version that read it). `pipestruct receipt --pack` emits all three; without it a run is still a receipt, because a receipt without a recipe is evidence, not a repeatable build. A record format can also arrive as a pack input; the dotthis consumer in `examples/` is one.

## What does 1.0.0 freeze?

The stable surface: the package entry points, the CLI verbs and exit codes, the vocabularies, the nine stages, the refusal codes, the trace, the record kinds, the agent front matter, the pack surface, the worker wire, the dialect manifest, the ledger schema and the pipe contract. 1.x may only extend them; a breaking change is 2.0.0 after a deprecation. [The stable surface](/pipestruct/reference/stable-surface) is the list.

## How do I run it in CI?

Run `pipestruct lint <packs-dir>` to check the manifests, `pipestruct core .` and `pipestruct layers .` to hold the dependency direction, `pipestruct audit --trace <file>` to check a recorded run, and `pipestruct stage publish before` before a publish. This repository runs the same gates on every push, and its own `prepublishOnly` runs the battery plus the `publish/before` stage.

## What Node version do I need?

Node 20 or newer. The package has zero runtime dependencies. The Python and PHP ports need Python 3 and PHP 8 respectively, and the WordPress guide needs WordPress 6 or newer.

## How do I report a security issue?

Open a private security advisory on the repository rather than a public issue. `SECURITY.md` in the repository root has the scope and the response expectation. The short version: a pipe that can be made to dial while unarmed, a pack that can escape the surface gate, or a receipt that can be rewritten is in scope; a policy you disagree with is a conversation, not a vulnerability.

## What is the license?

MIT.
