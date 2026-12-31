---
title: "Tenants, one credential and one line"
description: "The tenant table: one credential and one budget line per installation, installation tokens minted and refreshed behind a single door, and a handle that can go in a receipt because the token cannot."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
permalink: reference/tenants
layout: default
version: 1.1.1
---

# Tenants, one credential and one line

A forge counts per credential. So a gate that keeps one token for every installation is a gate that spends one customer's quota on another customer's traffic, and the first anyone hears of it is a 403 on an account that did nothing. `src/tenants.mjs` is the table that keeps them apart.

## The two mistakes it refuses

An id that is not in the table is `unknown_tenant`. There is no default row and no first row, so a typo cannot spend a credential that is in the table. This is the whole reason the lookup refuses instead of returning null: a caller that falls back to "the only tenant there is" is a caller that has one tenant and two customers.

The credential never appears where a receipt can reach it. A handle carries `id`, `fingerprint` (twelve hex characters of a SHA-256, so two receipts that name the same credential can be joined) and `describe()`. The token comes out of one method, `credential()`. `describe()` returns `{ id, credential: 'token' | 'installation', installation, fingerprint, expiresAt, limit, remaining }` and no token, so it is safe in a log line or a receipt.

## A row is a token or an installation

```js
import { createTenants } from 'pipestruct';

const tenants = createTenants({
  tenants: {
    acme: { token: process.env.ACME_TOKEN, limit: 40 },
    globex: { installation: 4711 },
  },
  budget: { limit: 100, windowMs: 60_000 },
  mint: async ({ tenant, installation }) => appToken(installation),
});

const acme = tenants.for('acme');
const globex = tenants.for('globex');

const request = connector.build({ event, token: await globex.credential() });
const result = runPipe({ pack, events, rendering, budget: globex.budget });
```

A row is exactly one of `token` or `installation`, refused as `bad_tenant` when it is both or neither. A token that is empty, not a string, or carries a control character is `bad_tenant` too, because a credential with a newline in it splits the header it is sent in. An `installation` row needs a `mint` function; without one the table refuses at construction rather than at the first request.

## Minting and refresh

`credential()` returns the static token for a token row, and for an installation row it mints through the function you passed, caching `{ token, expiresAt }`. Two rules make it safe under a burst:

- A mint that is already running is shared. Every caller that asks while it runs gets the same promise, so the moment a token expires does not mint one token per waiting request.
- A token with less than sixty seconds left is minted again before it is used, so a request does not leave with a credential that dies in flight. `now` is injectable, which is how the test moves the clock instead of sleeping.

A mint that throws, returns nothing, or returns a credential that is already expired is `credential_unavailable`, and the message names the tenant and not the token.

## The line

Each tenant spends from its own row of the subject budget (`src/budget.mjs`), keyed as `account:<id>`. A row may carry its own `limit`, which narrows the table's ceiling and never raises it: the table is the operator's ceiling and a row is one customer's allowance under it. `budget` has the shape the harness already spends (`limit`, `remaining`, `spend(n)`), so it is passed straight to `runPipe`, and the receipt's attribution then reports that tenant's limit and remaining count.

One tenant at its limit does not stop another: exhaustion defers with the reason ``budget exhausted, deferred`` on that tenant's line only.

## What it is not

The table does not dial, does not read the environment, and does not know what a GitHub App is. Minting is the caller's function because minting is a network call and a private key, and neither belongs in a module that a test can drive with a fixed clock. The connector still owns the destination, and it refuses a token it cannot send as a header, so the credential is checked at both doors: where it is chosen and where it is written.

[Auth refresh and the levers](/pipestruct/reference/auth-refresh) says which levers cover a refresh throttle, a Retry-After hold and one refresh at a time, and why a needs-reauth state is a refusal rather than a deferral.
