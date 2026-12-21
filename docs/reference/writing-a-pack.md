---
title: "Writing a pack"
description: "The lowest rung: define a policy with three files and no other layer. What a pack is, what it may carry, and what it has to ask the frame for instead."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 8
permalink: reference/writing-a-pack
layout: default
version: 0.9.0
---

# Writing a pack

You do not have to write an adapter, a connector, a server or a service. Most extensions are a pack, and a pack is three files.

```text
packs/public/pipe-your-idea/
  pack.json     the manifest, per the packstruct spec
  index.js      the pipe: what happens to an event
  README.md     the rule, stated before the module is described
```

`packs/public` is the community surface. A pack declares its tier, so a public pack cannot quietly become private later, and the tier is the disclosure claim rather than a label.

## The manifest

```json
{
  "schemaVersion": 1,
  "name": "pipe-your-idea",
  "description": "One sentence about the policy this holds and what it refuses.",
  "version": "0.1.0",
  "entry": "index.js",
  "hooks": { "afterDecide": "countVerdicts" }
}
```

The manifest is checked against a schema the operator loads, not one the pack brings, so a manifest cannot describe itself into validity. `hooks` is optional and maps a frame point to an export name in the entry module.

## The pipe

```js
import { ACTION, VERDICT, decision } from 'pipestruct/contract';

export default {
  id: 'pipe-your-idea',
  appliesTo: (event) => event.class === 'serial',

  decide({ event, state, budget }) {
    if (!budget.left) {
      return decision({ verdict: VERDICT.BOUNDED, action: ACTION.DEFER, reason: 'no budget' });
    }
    return decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'plain' });
  },
};
```

`decide` returns one of four verdicts and one of five actions. It is pure: no socket, no clock, no file, and the state it gets is the map the harness passes in.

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
- a refusal in any member stops the mash, and the refusal is the member's own, with its own code,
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

## The check

```console
$ pipestruct lint packs/public
{ "ok": true, "verdicts": [ { "pack": "pipe-your-idea", "verdict": "HELD" } ] }
```

The gate reads the manifest and the tree. It does not run your code, so a hostile pack cannot execute during the check, and the same gate is what `pipestruct stage publish before` runs before this repository publishes.
