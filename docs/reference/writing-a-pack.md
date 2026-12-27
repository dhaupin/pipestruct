---
title: "Writing a pack"
description: "The lowest rung: define a policy with three files and no other layer. What a pack is, what it may carry, and what it has to ask the frame for instead."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-21
permalink: reference/writing-a-pack
layout: default
version: 1.1.1
---

# Writing a pack

You do not have to write an adapter, a connector, a server or a service. Most extensions are a pack: two required files, and a third that states the rule.

```text
packs/public/pipe-your-idea/
  pack.json     the manifest, per the packstruct spec (required)
  index.mjs     the pipe: what happens to an event (required)
  README.md     the rule, stated before the module is described
```

The tier is the directory a pack sits in (`public` or `local`), so a public pack cannot quietly become private later, and the tier is the disclosure claim rather than a label. A pack of your own can live in any tree; `packs/public` is this repository's community surface, not a requirement.

## The manifest

```json
{
  "schemaVersion": 1,
  "name": "pipe-your-idea",
  "description": "One sentence about the policy this holds and what it refuses.",
  "version": "0.1.0",
  "entry": "index.mjs",
  "hooks": { "afterDecide": "countVerdicts" }
}
```

The manifest is checked against a schema the operator loads, not one the pack brings, so a manifest cannot describe itself into validity. `hooks` is optional and maps a frame point to an export name in the entry module.

The module's `id` must equal the manifest `name`, because the registry grants that name. A mismatch is `bad_pack`, and the refusal names whatever the module called itself through `show`, so a `Symbol` is a refusal rather than a `TypeError`. The loader copies the entry's own fields once, behind a guard, so a getter in the module that throws is `bad_pack` with the message rather than an engine error, and the copy the loader checks is the copy it returns. An entry that does not parse, throws at import or has a default export that cannot be read is `bad_pack` for the same reason: the file is the caller's, and the CLI must not report it as an engine bug.

A hook table is read once too: the validated copy is the table that returns, so a stateful getter cannot pass the gate and then throw or change when the loader builds its result.

The entry is an ES module. Name it `.mjs` unless the nearest `package.json` sets `"type": "module"`; Node reads a `.js` file as CommonJS otherwise, and the import fails before the pack can decide. The loader refuses that case with `bad_manifest` and names the fix. A worker pack is the exception: its entry is the host-native program the child runs, declared beside the manifest in `worker.json`, and `packstruct lint` reports it as `entry-foreign` rather than importing it.

## The pipe

```js
import { ACTION, VERDICT, decision } from 'pipestruct/contract';

export default {
  id: 'pipe-your-idea',
  appliesTo: (event) => event.class === 'serial',

  decide({ event, state, budget }) {
    if (budget.exhausted) {
      return decision({ verdict: VERDICT.BOUNDED, action: ACTION.DEFER, reason: 'no budget' });
    }
    return decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'plain' });
  },
};
```

`decide` returns one of four verdicts and one of five actions. It is pure: no socket, no clock, no file, and the state it gets is the map the harness passes in. A returned decision must be readable: a getter or proxy trap that throws is `bad_decision`, not a stack, because the harness copies the fields first.

## What a pack may import

Two modules, and the check is a gate rather than a convention:

```js
import { decision } from 'pipestruct/contract';   // the verdict and action vocabulary
import { refuse } from 'pipestruct/refusals';      // the refusal vocabulary
```

Everything else is refused with `layer_capability`, before the module is imported, so a pack that reaches for the host never runs:

- `node:*` builtins, and any dependency the frame did not audit,
- any module in `src/` other than those two, including the package root, because the root entry is the frame and importing it makes every gate optional,
- a computed `import(name)`, which cannot be read at all,
- the globals that reach past the frame: `process`, `globalThis`, `eval`, `new Function`, `fetch`, `XMLHttpRequest`, `WebSocket`, `createRequire`.

A dial goes through a rendering, never around one. A local helper is followed, so moving an import one file away does not hide it. `spec/pack-surface.md` is the contract, and `pipestruct lint` reports a pack that breaks it rather than waiting for the first run to import something it should not.

## Packs carry hooks

A pack is a hooks beast. The four frame points are available to a pack, declared in the manifest and exported from the module:

```js
export function countVerdicts({ decided }) {
  metrics.increment(`verdict.${decided.verdict}`);
}
```

```json
{ "hooks": { "afterDecide": "countVerdicts" } }
```

Three rules hold:

- a pack's hooks are **scoped to that pack's own runs**, because a pack already sees every event of its own pipe through `decide` and a hook that reached another pipe's events would be an escalation,
- all four frame points are available, including `onRefusal`, which sees the refusal that stopped the pack's run and cannot replace it,
- a declared hook the module does not export is a refusal at load, not a silence,
- a hook returns nothing. A return value is refused with `hook_rewrite`, because a return value is how a rewrite starts.

## Mashing

A mash is several packs over one event stream, and it takes the **strictest** decision any member reached. Not the first, not the last: adding a pack to a mash can tighten it and can never relax it.

```js
import { mash } from 'pipestruct';

const firewall = mash([myOwnPack, shippedSecretScan, shippedHeaderPolicy]);
```

| action | rank |
|---|---|
| `forward` | 0 |
| `degrade` | 1 |
| `merge` | 2 |
| `defer` | 3 |
| `drop` | 4 |

Four things follow:

- a member whose `appliesTo` is false is not consulted, and if no member applies the mash forwards with `no member applies`,
- a member whose `appliesTo` throws is `bad_mash`, and a member's own refusal passes through with its code,

- a refusal in any member stops the mash, and the refusal is the member's own, with its own code,
- a member `decide` that throws without a refusal is `bad_mash`, so one broken member cannot look like an engine error,

- the receipt names the member that decided, so a mash stays auditable,
- a member's hooks run through the mash in member order.

A mash is granted by its members and not by an id of its own, so composition adds no authority. It can only narrow what the members already allow, and a mash cannot smuggle a pack the registry never approved inside one it did.

## There is no first-party privilege

A pack you wrote at home and a pack this repository ships are the same thing to the frame. Both are a manifest and a pipe, both go through the same manifest gate, both are granted by the same registry, and both are refused with the same code when the registry does not allow them. Being shipped here is not a grant.

The only difference is where the file sits, and where a file sits confers nothing. That is what makes it safe to run a stranger's pack next to your own, and it is why a mash of the two is unremarkable.

One thing does differ, and it is about how the pack is run rather than what it is allowed to do. The import scan is a review gate: it reads your file as text and refuses the honest mistake, and it can never be complete, so a pack from outside this repository runs out of process behind `worker: 1` where the boundary is a process and not a rule. A pack in this repository runs in process with the scan, because the repository is the review. Write for the wire if your pack is going somewhere else: `spec/worker.md` is the contract and `src/worker-child.mjs` is a child to copy.

## What a pack has to ask for

A pack cannot dial, cannot keep a timer, and cannot hold state between runs. Those are levels, and levels belong to other layers:

| you want | you write | the registry grants |
|---|---|---|
| to reach a host | a connector | `dial` on one object |
| to keep a clock or a cache | a service | `hold`, `schedule` |
| to serve a port | an `srv` | `dial`, `hold`, `schedule` |

That is the point of the engine rather than a limitation of it. A pack that needs the network asks for a connector, and the registry decides which object that connector may reach. The pack never holds the credential.

## `.this` records

A record format is a payload. The `.this` format is arriving as a pack input: a record is what an event carries, and a pack decides what happens to it, which is the same contract as any other payload. Nothing in the frame knows what a record is, which is why the format can arrive as a pack rather than as a change to the engine.

## Lint it and run it

The gate reads the manifest and the tree. It does not run your code, so a hostile pack cannot execute during the check.

```console
$ pipestruct lint ./my-packs
{
  "ok": true,
  "verb": "lint",
  "dir": "./my-packs",
  "verdicts": [ { "pack": "pipe-your-idea", "verdict": "HELD" } ],
  "refusals": []
}
```

A run is the other half. The pack above forwards a serial event:

```json
[{"id":"r1","class":"serial","seq":0,"payload":{"path":"/repos/acme/app"}}]
```

```console
$ pipestruct run --pack ./my-packs/public/pipe-your-idea --events ./serial.json
{
  "ok": true,
  "verb": "run",
  "tier": "staging",
  "rendering": "virtual",
  "receipts": [ { "event": "r1", "action": "forward", "verdict": "HELD", "reason": "plain", "outcome": "virtual" } ]
}
```

The same lint runs in this repository's CI, and `pipestruct stage publish before` is the stage that may refuse a publish. A pack from outside this repository runs out of process behind `worker: 1`, where the boundary is a process and not a scan.
