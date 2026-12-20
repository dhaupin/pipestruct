---
title: Why a broker
description: The extension that holds the credential is the bug. What goes wrong when every extension owns the token, the socket and the retry budget, and what a broker changes.
nav_order: 2
---

A phone hands an app a privileged call without handing it root. The app asks, the platform holds the privilege, checks the grant, does the dangerous part, and tells the app what happened. Nothing about that arrangement is new, and no app vendor considers it a limitation.

An extension that holds a GitHub token, an open socket and its own retry loop is the other arrangement. It is the one most CI and automation code still uses, and it fails in four ordinary ways.

**The policy lives in the extension.** A header policy, a credential scrub, a CORS pair that cannot hold: each one is a rule somebody has to remember to apply, in every extension, forever. The extension that forgets is the one that ships.

**The credential is everywhere.** A token copied into an extension is a token in a log, a cache, a crash dump and a fork. Revocation becomes an inventory problem.

**A burst is invisible until the ban.** A retry loop that looks reasonable per extension is a thousand calls a minute when six of them run at once, and the forge answers with a rate limit that arrives after the damage.

**Nothing is recorded.** When a decision turns out to be wrong, the extension can say what it did, or it can say nothing. There is no third option, because the decision was never written down before it was made.

## What the frame changes

The frame holds the credential and the socket. The registry says which extension may ask for what. Every answer is a receipt you can read later, written before the decision rather than after it.

An extension gets access to a level of the frame - routing, egress, scheduling, state, a port - and never the privilege behind it. The layer a module lives in caps what it may ever hold, and the layer check reads the source rather than importing it, so a hostile contribution cannot run during the audit.

## What it costs

Three things, stated plainly.

- A pack is three files, not one function: a manifest per the packstruct spec, a pipe, and a README that states the rule. The manifest is what makes the extension checkable, and checkable is the point.
- The engine owns the arithmetic. A rule names a lever; it does not implement the queue. That is a real constraint on what a pack can express, and it is why a property can be tested without a clock or a socket.
- Refusals are codes. An unregistered code is itself a refusal, so a typo cannot become a logged finding. That is a closed vocabulary to learn.

## What it does not cover

The `http` and `forge` renderings are shapes with an injected transport, not a shipped client. Nothing here pushes to a forge on its own. The engine classifies and paces; the transport you inject is what dials.
