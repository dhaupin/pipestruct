---
title: "Start here"
description: "New to pipestruct? Install it, run a shipped pack, read the receipt, and write your first pack in about five minutes. No prior knowledge assumed."
author: "Creadev.org"
lang: "en"
date: 2026-12-21
last_modified_at: 2026-12-21
nav_order: 2
permalink: start
layout: default
version: 1.0.0
---

# Start here

pipestruct is a broker for privileged operations. Your code asks a pipe to do one dangerous thing, the pipe decides whether it may happen, and the frame leaves a receipt that says what it decided. Your code never holds the credential, the socket, or the retry loop.

This page takes about five minutes. It ends with a pack you wrote, running, and a receipt you can read. It assumes Node 20 or newer and nothing else.

## 1. Install it

```bash
mkdir pipe-demo && cd pipe-demo
npm init -y
npm install pipestruct
```

The package has no runtime dependencies. `npx pipestruct --help` prints every verb.

## 2. Run a shipped pack

A pipe is a pack: a directory with a manifest and an entry module. Six policies ship with the package. The write coalescer is the clearest first run: it folds repeated writes to one key into one call.

```bash
cat > events.json <<'JSON'
[{"id":"e1","key":"src/a.js","class":"coalescible","seq":0,"payload":{"body":"v1"}},
 {"id":"e2","key":"src/a.js","class":"coalescible","seq":1,"payload":{"body":"v2"}}]
JSON

PACKS="$(npm root)/pipestruct/packs/public"
npx pipestruct run --pack "$PACKS/pipe-write-coalesce" --events ./events.json
```

The command prints one JSON object. `receipts` is the list of decisions, `trace` is the record of the run, and `queue` holds anything that was deferred. The important rows are:

| event | action | verdict | reason | outcome |
| --- | --- | --- | --- | --- |
| e1 | merge | SHAPED | queued for last write wins on the key | nothing sent |
| e2 | merge | SHAPED | queued for last write wins on the key | nothing sent |
| e2 | forward | SHAPED | coalesced 2 writes of src/a.js | virtual |

Two events in, one call out. The third row is the flush: it arrives after the event list, carries the last write of the key, and names how many writes it absorbed. The earlier two are recorded as superseded, not as sent.

`outcome: virtual` means the call was recorded rather than dialed. The default rendering does not open a socket, which is why every example on this page is safe to run.

## 3. Read the receipt

Every receipt answers four questions.

| field | the question it answers |
| --- | --- |
| `verdict` and `action` | what the pack decided, using the frame's vocabulary |
| `reason` | why, in a sentence the pack wrote |
| `outcome` | where the call went, or `null` when a merge or a deferral sent nothing |
| `attribution` | who spent the call and from which row (`consumer`, `capability`, `budget`, `remaining`) |

`at` is the frame's clock, not wall time, so a replay produces the same numbers. `--trace run.json` saves the record, and `pipestruct audit --trace run.json` checks it offline without spending a call.

## 4. Write your first pack

A pack is a directory under a packs tree. It needs two files, and a third that states the rule.

```text
my-packs/public/pipe-hello/
  pack.json     the manifest
  index.mjs     the pipe: what happens to an event
  README.md     the rule, stated before the module is described
```

The manifest:

```json
{
  "schemaVersion": 1,
  "name": "pipe-hello",
  "description": "Forwards a read and says why.",
  "version": "0.1.0",
  "entry": "index.mjs"
}
```

The pipe:

```js
import { ACTION, VERDICT, decision } from 'pipestruct/contract';

export default {
  id: 'pipe-hello',
  appliesTo: (event) => event.class === 'read',
  decide() {
    return decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'a read, nothing to coalesce' });
  },
};
```

A pack imports two modules and nothing else: `pipestruct/contract` for the vocabulary and `pipestruct/refusals` for the refusal codes. The pack surface gate refuses anything else before the module is imported.

The entry is an ES module. Node reads a `.js` file as CommonJS unless the nearest `package.json` sets `"type": "module"`, so name the entry `.mjs` and it loads in every project. If you name it `.js` in a CommonJS tree, the loader refuses with `bad_manifest` and names the fix instead of throwing a `SyntaxError`.

A read event and the run:

```bash
cat > reads.json <<'JSON'
[{"id":"r1","class":"read","seq":0,"payload":{"path":"/repos/acme/app"}}]
JSON

npx pipestruct lint ./my-packs
npx pipestruct run --pack ./my-packs/public/pipe-hello --events ./reads.json
```

`lint` checks the manifest and the tree without running your code. `run` prints the receipt: `r1`, `forward`, `HELD`, `a read, nothing to coalesce`, `virtual`.

## 5. Keep going

| you want to | read |
| --- | --- |
| use a policy that already ships | [Recipes](/pipestruct/recipes) |
| write a pack that does more | [Writing a pack](/pipestruct/reference/writing-a-pack) |
| know exactly what a decision may say | [The pipe contract](/pipestruct/reference/pipe-contract) |
| put it in front of an agent | [In front of an agent](/pipestruct/guides/run-an-agent) |
| run it in Python, PHP or WordPress | [Run it](/pipestruct/guides) |
| operate a budget, a tenant table or a ledger | [Tenants](/pipestruct/reference/tenants) and [Records](/pipestruct/reference/records) |
| see what 1.x will not change | [The stable surface](/pipestruct/reference/stable-surface) |

## The rule behind every example

A pipe never dials unless its key is armed. The `http` and `forge` renderings refuse while unarmed, and refuse again when armed without an injected transport. A `staging` run refuses to dial at all. That is why every command here uses the default `virtual` rendering: the docs can show a decision without reaching a network. To dial, inject a transport in your own code and grant the pipe a key. The [runtime](/pipestruct/reference/runtime) page has that door.

## Exit codes

| code | meaning |
| --- | --- |
| 0 | a decision was held |
| 1 | a finding |
| 2 | a refusal, with a code from `spec/refusals.json` |
| 70 | an engine error, which is a bug in pipestruct itself and never a decision |

A file you name that cannot be read, parsed, or written is a refusal with the code its verb owns, not a stack trace. If you see 70, the bug is ours; the stack is printed so you can report it.
