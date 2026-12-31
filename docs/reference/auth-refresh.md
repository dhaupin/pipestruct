---
title: "Auth refresh and the levers"
description: "Which throttling levers cover a refresh, a Retry-After hold and one refresh at a time, and the two places where a credential is not a rate limit."
author: "Creadev.org"
lang: "en"
date: 2026-12-31
last_modified_at: 2026-12-31
permalink: reference/auth-refresh
layout: default
version: 1.1.1
---

# Auth refresh and the levers

This page answers a question from [bridgestruct #44](https://github.com/dhaupin/bridgestruct/issues/44): can pipestruct pace an auth refresh and a reacquisition without a second limiter in the bridge? The short answer is that the rate limit half is already here, and that a credential which cannot be refreshed is a refusal, not a deferral. Nothing on this page is a new engine feature.

The boundary is the one the family already drew. A bridge owns its auth awareness states, its refusals and the work it accepted. Pipestruct owns one attempt at a call, the wait that follows a ceiling, and the receipt for that decision. A lever that retried a dead credential would be a second limiter, and a dangerous one.

## What the levers cover

| Need | Lever | What it gives |
| --- | --- | --- |
| A refresh throttle | `createSubjectBudgets` | A row per subject. The kinds are `token`, `account`, `channel`, `address` and `session`. A full row returns false, and `sendPlan` turns that into a deferral with `reason: 'budget'`, a `retryAfterSeconds` equal to one window and a `maxAgeMs` at least that wait. |
| A hold for the service's own number | `backoffFromHeaders` | `Retry-After` in seconds or as an HTTP date, and the `x-ratelimit-remaining` plus `x-ratelimit-reset` pair. `sendPlan` turns the answer into a deferral carrying `retryAfterSeconds`. The wait has an hour ceiling, and a clamped wait also carries `retryAfterAsked` so the caller can see the service asked for more. |
| One refresh at a time | `createInFlight` | A per subject cap. With `limit: 1`, a second call finds the row full and is deferred with `reason: 'in-flight'` and a jittered wait. The slot is released in a `finally`, so a transport that throws does not leak it. |
| A queue that waits | The caller | The cap does not hold a queue. It returns the calls that were deferred, each with a deadline. The caller owns the queue and submits again after the wait. |
| An installation token refresh | `createTenants` | An installation row mints once, shares the running promise with every caller that asks, and mints again sixty seconds before expiry. `describe()` carries a fingerprint and an expiry, never the token. |
| Two identical reads in flight | `createResponseCache` | `run(key, loader)` shares one promise, so two callers get one result. This shape is caller side and read specific. |
| Duplicate requests before they are sent | `coalesce` | Last write per key survives and the earlier events are named as superseded. This is an input side merge. It does not hand the winner's result to the callers it replaced. |
| Several operations with one effect | `squash` | Many operations become one when the effect is identical. It is not a refresh shape, because a refresh has one effect and one result. |

## The two suspected gaps

### A coalesced refresh whose new secret must reach every caller

This gap is real at the pack layer and belongs above it. A pack returns a decision, and a decision carries a verdict, an action, a reason, a key and an optional `extra`. It cannot return a secret, because the decision is frozen and the receipt names it. `coalesce` would reduce ten refresh requests to one request, and the nine callers whose events were superseded would receive no result at all.

The shared result shape already exists twice in the engine, and neither is a pack. The tenant table shares one installation mint across every caller. The response cache shares one read across every caller. The tenant table covers an installation token, while a token row is static. A general refresh token row or credential provider is not modeled today.

If bridgestruct needs a shared refresh for a non installation credential, the right seam is the credential holder, not a lever. A refresh row in the tenant table, or a separate credential provider with the same shared promise and the same no secret in `describe()` rule, is the shape to design. That is a stable surface change, so it gets a design first and dhaupin's decision before code.

### A credential state with no clock

This gap is real. Every lever schedules a next attempt and needs a clock or a maximum age. A budget waits one window, a pace has an interval, an in flight slot has a wait, a `Retry-After` has a number of seconds, and `deferEvent` refuses a deferral with no `maxAgeMs`. A needs-reauth state has no next attempt.

A deferral would either retry a credential that cannot work or let owed work expire on a made up deadline. The honest door is a refusal to the caller, with the work held above the engine until a human signs in. The existing `credential_unavailable` code covers a mint that fails. Whether a separate code for needs-reauth is worth adding is a vocabulary decision and not part of this note.

A locked-out state splits in two. A rate limit with `Retry-After` can be deferred exactly once, using the service's own number. A ban with no retry time is terminal in the same way as needs-reauth.

## What the design must refuse

- **No retry or refresh loop against needs-reauth or a locked-out row.** A lever makes one attempt and returns a wait. A loop around it is a new limiter and a hammer.
- **No mapping of needs-reauth onto a budget, in flight or paced reason.** `BOUNDED` is for work that can land later. A hidden needs-reauth keeps the human from being asked.
- **No secret in a decision, an `extra`, a receipt or a trace.** The tenant fingerprint and `describe()` shape is the door. A new shared refresh shape must use it.
- **No queue that outlives the credential state without naming it.** `expire` names aged out work as a finding. It must not be how a dead credential is discovered.
- **No retry before a clamped `Retry-After`.** The service's number is the floor, and `retryAfterAsked` exists so a caller can see when the ceiling shortened it.

## Recommendation

Keep the boundary where it is. Bridgestruct owns the awareness states, the refusals and the accepted work. Pipestruct owns the one attempt, the deferral with a deadline and the receipt.

The existing levers cover a refresh throttle, a Retry-After hold and an installation token refresh. The two suspected gaps are a credential store question and a terminal state question, not a lever question. No engine change is proposed here. If a shared refresh for a non installation credential becomes necessary, write the credential provider design first and treat it as a stable surface change.
