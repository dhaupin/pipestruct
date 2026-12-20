---
title: "The extension layers"
description: "The five layers a pipe is extended through, the authority each one grants, and the gate that refuses a contribution which asks for more. The normative shape for SPEC v1 extensions."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 4
permalink: reference/extension-layers
layout: default
version: 0.9.0
---

# The extension layers

A pipe is extended through five layers. Three are required, because a frame without a way in, a way out and a way to serve is not a frame. The layer a module lives in decides what that module may do, so the authority of a contribution is visible in its path before a single line of it is read.

This is the security model of the extension surface. There is no sandbox and no capability token. The blast radius is the folder.

The extension surface is a filesystem surface, not a network one. `srv/http` serves `/healthz` and `/pipe/<id>` and nothing else, so a pack reaches the outside world only through a connector the operator granted. A frame that also served the packs tree would be publishing the registry as a side effect of serving traffic, and the tier claim would stop meaning anything.

## The five layers

| layer | required | dials | holds state | schedules | what it is |
|---|---|---|---|---|---|
| `packs/` | yes, by default | no | no | no | the decision. One pure function from event to verdict |
| `adapters/` | **yes** | no | no | no | translation between shapes. One way in, one way out |
| `connectors/` | **yes** | yes | no | no | the only layer that reaches the network, and only through an injected transport |
| `srv/` | **yes** | yes | yes | yes | the serving frame. It binds the port and owns the process |
| `services/` | no | no | yes | yes | things kept alive between forwards: buckets, breakers, timers, aggregates |

The matrix is the contract. A pack that needs to keep state is not a pack, it is a pack plus a service. A connector that needs to cache is not a connector, it is a connector plus a service. A service that needs to dial is not a service, it is a service that calls a connector.

## Why the layers exist at all

Because the alternative is a single extension point where every contribution has every capability, and then the only defence is reading every contribution. The frame ships to strangers, so it has to assume an onslaught of community junk. A layer model turns that into a small, checkable claim: this module is in `packs/`, therefore it cannot open a socket, read a file, spawn a process or keep a timer, and that is true by inspection of its imports rather than by trust in its author.

## The gate

`pipestruct layers <root>` reads the tree and never runs it. Each entry is a directory with an `index.js`, and its source is scanned for module specifiers before anything is imported. A hostile module cannot execute during the check.

A layer may not import what its row forbids. The forbids are short and named:

| imported | packs | adapters | connectors | srv | services |
|---|---|---|---|---|---|
| `node:child_process`, `node:vm`, `node:inspector`, `node:worker_threads` | no | no | no | no | no |
| `node:fs`, `node:fs/promises` | no | no | no | yes | yes |
| `node:net`, `node:http`, `node:https`, `node:tls`, `node:dgram` | no | no | yes | yes | no |
| `node:timers`, `node:timers/promises` | no | no | no | yes | yes |

No layer may spawn a process, start a VM or reach the inspector. A spawn is a privilege break, and a frame that lets a pack make one has no layers left. When the frame genuinely needs to launch something, that is a named rendering with an injected transport, not an import.

The gate refuses with a registered code, so a failure is a sentence rather than a stack trace:

```console
$ pipestruct layers .
{
  "ok": false,
  "findings": [
    { "code": "layer_capability", "layer": "packs", "id": "public/sneaky",
      "specifiers": ["child_process"] }
  ]
}
```

## What a shipped pack refuses

A pack is the extension surface, so its input is hostile by assumption. The rule the shipped packs share is that a value they cannot read as their default is refused rather than defaulted, because every default in a pack is the less safe branch. Four cases, each a refusal with a registered code:

- `pipe-header-policy` refuses a header name that is not an RFC 9110 token and a value carrying CR, LF or NUL (`unsafe_header_policy`). Those are not headers, they are attempts to write one. It also refuses two spellings of one name under different casing, because the policy check reads one and a transport may send the other: `Access-Control-Allow-Origin: *` next to `access-control-allow-origin: https://ok` defeated the wildcard-with-credentials refusal itself before that rule existed.
- `pipe-conditional-cache` refuses an etag that is not a string or carries a control character, because the value is stored and replayed into `If-None-Match` on every later read of the key.
- `pipe-write-coalesce` refuses a `force` that is neither `true` nor `false`. `force: "true"` is a force push by another name, and coalescing it across is the one thing that pipe promises never to do.
- `pipe-mutative-pace` honours the forge's `Retry-After` under an hour ceiling, and the receipt says `clamped` when it did, because `retry-after: 999999999` is a number a transport would sleep on for decades.

## The services layer

The four levers are pure. They have no clock and no memory, which is what makes them testable and what makes the five properties checkable. A refilling bucket needs both, so it cannot be a lever. Until this layer existed, the choice was to smuggle a clock into a pack or to give up on refilling, and both are worse than a layer that says plainly: this runs, it stays alive, and it is not a lever.

A service declares a `tier` and exports `start` and `stop`. The frame refuses a service that cannot stop, because a service with a timer and no stop outlives the pipe that started it, and that leak is the exact failure this layer exists to prevent.

```js
export function createTokenBucket({ capacity = 10, refillPerSecond = 1, now = Date.now } = {}) {
  // start() arms the interval, stop() clears it, take() reads the clock
}
```

The clock is injected so a test can move time without sleeping. That is the same discipline as the harness: the frame owns time, so the module does not have to.

## The default is not a limit

`packs/public/` ships four packs and now a fifth, the header policy. It is a starting set, not a boundary. Nothing in the frame restricts which packs may be added, and that is deliberate: a limit would have to be a list, and a list of what is allowed is a list someone has to maintain against a community that will not wait for it.

What the frame does instead is make each contribution's authority visible and cheap to check. A new pack is three files, a manifest, an entry and a README, and the gate says whether it stayed inside its layer. The tier in the manifest is the disclosure claim, and widening a tier needs a grant, so a public pack cannot quietly become a private one.

## What a contribution looks like

```text
adapters/my-shape/
  README.md      what it translates, and what it refuses
  adapter.json   schemaVersion, name, description, version, entry
  index.js       export default { id, adapt() }
```

The manifest is the same shape in every layer, with the same three required fields. The README is not decoration: it is the first thing a stranger reads, so it states the rule the layer imposes before it describes the module.

## Refusals

| code | meaning |
|---|---|
| `unknown_layer` | an extension names a layer outside the five |
| `missing_layer` | a required layer is absent or empty |
| `layer_capability` | an extension imports authority its layer does not grant, by `import`, `export ... from`, `require` or a literal `import()` |
| `service_unmanaged` | a service cannot be started, stopped or tiered |
| `missing_entry` | a layer directory has no entry point |
| `bad_manifest` | the manifest is unreadable, or its `entry` climbs out of the layer directory |
