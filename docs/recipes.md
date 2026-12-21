---
title: "Recipes"
description: "Task-shaped examples with the real command and the receipt it prints: pace a serial API, refuse a secret, make a read conditional, add a header policy, defer instead of drop, and receipt one action over many calls."
author: "Creadev.org"
lang: "en"
date: 2026-12-21
last_modified_at: 2026-12-21
nav_order: 15
permalink: recipes
layout: default
version: 1.0.0
---

# Recipes

Each recipe is a task, the events it takes, the command, and the receipt the command actually printed. The packs are the six that ship with the package, so every command works from a fresh install.

If you have not installed anything yet, do [Start here](/pipestruct/start) first. These recipes assume this line:

```bash
PACKS="$(npm root)/pipestruct/packs/public"
```

The default rendering is `virtual`, so nothing here dials. The last recipe proves that on purpose.

## Pace serial calls

Use it when a comment, a review, a merge or a release has to happen in order and none of them may be merged. The pack spaces the calls and obeys a forge's `Retry-After`, with a one hour ceiling so a hostile header cannot park a call for a year.

```bash
cat > serial.json <<'JSON'
[{"id":"s1","class":"serial","seq":0,"payload":{"path":"/repos/acme/app/pulls/1/merge"}},
 {"id":"s2","class":"serial","seq":1,"payload":{"path":"/repos/acme/app/issues/2"}}]
JSON

npx pipestruct run --pack "$PACKS/pipe-mutative-pace" --events ./serial.json
```

| event | action | verdict | reason |
| --- | --- | --- | --- |
| s1 | forward | HELD | serialized, next slot at 1000ms |
| s2 | forward | HELD | serialized, next slot at 1001ms |

Both calls happen. The pack spaces them; it never folds two serial operations into one. A `retryAfter` in the payload is read in seconds and wins over the local interval, clamped at 3600000ms.

## Refuse a secret before it reaches the network

Use it when a payload is assembled from user input, an agent's memory, or a file that might carry a credential. The pack names the shape and the path, and never echoes the value.

```bash
cat > secret.json <<'JSON'
[{"id":"k1","class":"serial","seq":0,"payload":{"body":"token=ghp_abcdefghijklmnopqrstuvwxyz0123456789"}}]
JSON

npx pipestruct run --pack "$PACKS/pipe-secret-scan" --events ./secret.json
```

The refusal goes to stderr and the process exits 2:

```json
{
  "ok": false,
  "code": "pipestruct_secret_in_payload",
  "detail": "k1: github_token at payload.body"
}
```

There is no receipt because there was no decision to settle: the pack stopped the run. The value is not in the message, which is the point. A payload that cannot be scanned (deeper than six levels, or more than five thousand nodes) is `unscannable_payload`, not a pass.

## Make a read conditional

Use it when the same read happens again and again and the service supports validators. The pack remembers the etag per key and sends it as `If-None-Match` on the next read. A `304` reuses the cached body and does not spend the primary budget.

```bash
cat > cache.json <<'JSON'
[{"id":"c1","class":"read","seq":0,"payload":{"etag":"\"abc123\"","path":"/repos/acme/app"}},
 {"id":"c2","class":"read","seq":1,"payload":{"path":"/repos/acme/app"}}]
JSON

npx pipestruct run --pack "$PACKS/pipe-conditional-cache" --events ./cache.json
```

| event | action | verdict | reason |
| --- | --- | --- | --- |
| c1 | forward | HELD | no cached validator, plain read |
| c2 | forward | SHAPED | conditional request carries If-None-Match "abc123" |

The second receipt is `SHAPED` rather than `HELD` because the frame changed the request. The etag is validated at intake: a non-string or a value carrying a control character is `bad_event`, so a validator cannot split the request it is echoed into.

## Give a response a header policy

Use it when a response leaves your code and you do not want to trust every caller to remember the browser boundary. The pack adds the baseline headers, adds a CSP to HTML that has none, and refuses a CORS pair that cannot work.

```bash
cat > headers.json <<'JSON'
[{"id":"h1","class":"read","seq":0,"payload":{"headers":{"content-type":"text/html; charset=utf-8"}}}]
JSON

npx pipestruct run --pack "$PACKS/pipe-header-policy" --events ./headers.json
```

The receipt says what it added:

```text
h1 forward SHAPED | added x-content-type-options, referrer-policy, cross-origin-opener-policy, cross-origin-resource-policy, content-security-policy
```

A wildcard origin with credentials is refused with `pipestruct_unsafe_header_policy` and the reason, because a proxy that rewrites one of the pair and not the other turns a browser refusal into a hole. A header name that is not a token, a value carrying a control character, or one name spelled twice in different casing is refused too.

## Defer instead of drop

Use it when a budget is real. A full row defers the work for one window and queues it; it never drops the work silently. The ledger makes the count survive the process, which is what a quota means across restarts.

```bash
cat > four.json <<'JSON'
[{"id":"e1","key":"src/a.js","class":"coalescible","seq":0,"payload":{"body":"v1"}},
 {"id":"e2","key":"src/a.js","class":"coalescible","seq":1,"payload":{"body":"v2"}},
 {"id":"e3","key":"src/a.js","class":"coalescible","seq":2,"payload":{"body":"v3"}},
 {"id":"e4","key":"src/b.js","class":"coalescible","seq":3,"payload":{"body":"x","force":true}}]
JSON

npx pipestruct run --pack "$PACKS/pipe-write-coalesce" --events ./four.json --budget 1 --ledger .pipe/budget.json
```

The force push spends the only call, so the coalesced write is deferred by name:

| event | action | verdict | reason | outcome |
| --- | --- | --- | --- | --- |
| e4 | forward | HELD | force push, exempt from coalescing | virtual |
| e3 | defer | BOUNDED | budget exhausted, deferred | nothing sent |

`queue` carries the deferred event with its frame time and expiry. The ledger beside it is the durable count:

```json
{"schemaVersion":1,"spent":1}
```

The next process that opens the same ledger starts at one spent, not at zero. A ledger that cannot be read refuses instead of starting fresh, and two runs that share one spend from one count under a lock.

## One action over many calls

Use it when an agent's one logical action becomes dozens of tool calls. A fan-out receipt names the action and every attempt by the hash of its trace, so forty calls are one action to an auditor.

```bash
cat > events.json <<'JSON'
[{"id":"e1","key":"src/a.js","class":"coalescible","seq":0,"payload":{"body":"v1"}},
 {"id":"e2","key":"src/a.js","class":"coalescible","seq":1,"payload":{"body":"v2"}}]
JSON

npx pipestruct run --pack "$PACKS/pipe-write-coalesce" --events ./events.json --trace t1.json
npx pipestruct run --pack "$PACKS/pipe-conditional-cache" --events ./cache.json --trace t2.json
npx pipestruct fanout --action release-1 t1.json t2.json --out fanout.json
```

`fanout.json` is the `.this` record. The body is written beside it as `fanout-release-1.json`, and `meta.action` is the most severe action any attempt reached:

```json
{
  "meta": { "action": "merge", "attempts": 2, "moved": "7284b318cbf22c445f7420b67c3c81115c98172084cfed74fed4e92aa3659a95" }
}
```

The engine can check that each trace is a trace and that the action id is a simple token. It cannot check that two traces are the same action; that claim is the caller's, and the record says so by naming the attempts.

## Validate an agent definition

Use it when an agent is handed a gate. A definition is Markdown with YAML front matter plus a `gate` block that binds a provider, a subject, the nine stages and a window. The validator enforces every field, so a field nobody reads is not quietly ignored.

```bash
npx pipestruct agent "$(npm root)/pipestruct/agents/pipestruct-gatekeeper.md"
```

The answer is `{"ok": true, "verb": "agent", ...}` with the parsed name, tools and gate. `pipestruct agents ./agents` validates a directory, and `pipestruct agentSchema` prints the schema as data for a host outside this loop.

## Prove nothing dials

Use it when you need to show a teammate, or a reviewer, that the default path has no socket. The default tier is `staging`, and staging refuses to dial at all.

```console
$ npx pipestruct run --pack "$PACKS/pipe-write-coalesce" --events ./events.json --rendering http
{
  "ok": false,
  "code": "pipestruct_staging_dials",
  "detail": "staging cannot use http"
}
```

Ask for a private tier and the answer changes from "staging may not dial" to "nothing armed the pipe":

```console
$ npx pipestruct run --pack "$PACKS/pipe-write-coalesce" --events ./events.json --tier private --rendering http
{
  "ok": false,
  "code": "pipestruct_unarmed_rendering",
  "detail": "http"
}
```

Both are refusals with a registered code and exit 2. A real dial needs an injected transport and an armed pipe, which is a decision your code makes, not a default this package can fall into.
