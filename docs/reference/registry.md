---
title: "The registry"
description: "Objects, groups, permissions and travelers. The global registry that decides what may run, what it may touch, and what it may never see. One mechanism at three sizes."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
permalink: reference/registry
layout: default
version: 1.0.0
---

# The registry

The layers say what kind of module a contribution is. The registry says whether that module may run at all, and what it may touch if it does.

Nothing runs under the registry without a traveler. A traveler is a module instance that has been let in: it has an id, a layer, and the groups it belongs to. Its authority is the union of those groups, intersected with what its layer may ever hold. Outside a registry the frame still runs unmanaged, which is what a test and a local run want and what a deployment must not do.

## Four nouns

**Objects** are the things worth protecting, declared once, with a kind: `pipe:demo`, `repo:acme/one`, `secret:forge-token`, `service:token-bucket`. A grant on an object that was never declared is refused, so a typo cannot silently grant nothing.

**Permissions** are the six verbs: `observe`, `decide`, `dial`, `hold`, `schedule`, `admin`.

**Groups** are a named set of permissions over a set of objects, and a group may include other groups. A group that asks for `*` is refused, because a wildcard is how a permission system becomes decorative.

**Schemas** are shapes the operator loads before a contribution arrives. A manifest that describes itself is documentation, not a control, so the registry holds the shape and the contribution is checked against it.

**Travelers** are the instances that act. `init({ id, layer, groups })` returns a handle with `may(permission, object)` and `assert(permission, object)`, and `stop(id)` revokes it.

## A traveler that outlives the process

A traveler built by `init` dies with the process that built it, so a receipt could name a consumer but never the same consumer twice. A traveler document is that label written down:

```json
{
  "traveler": "traveler: 1",
  "id": "tenant-a",
  "layer": "packs",
  "groups": ["tenant-a"],
  "revoked": false,
  "registry": {
    "objects": [{ "kind": "pipe", "id": "pipe-write-coalesce" }],
    "groups": [{ "id": "tenant-a", "permissions": ["decide"], "objects": ["pipe:pipe-write-coalesce"] }]
  }
}
```

```console
$ pipestruct run --pack packs/public/pipe-write-coalesce --events events.json --traveler tenant-a.json
```

The registry travels **inside** the document rather than beside it, because two files that must agree are two files that can disagree, and the failure would be a traveler granted by one registry and named by another. A document is read through the same bounded regular-file door as every other JSON input, so a FIFO or a device named as a traveler is `pipestruct_traveler_corrupt` before any grant is read. Loading a document goes through the same checks as declaring by hand, so a document cannot arrive with a grant the vocabulary does not allow: a group that asks for `dial` in the `packs` layer is refused as `pipestruct_layer_permission`.

Three rules keep it failing closed:

- A document that is not there refuses as `pipestruct_traveler_missing`, and one that will not parse, or carries a schema this engine does not write, refuses as `pipestruct_traveler_corrupt`. Neither falls back to an anonymous run.
- A revoked document refuses at load with `pipestruct_revoked`, before anything decides. Revocation that arrives after the spend is revocation that arrived too late. The flag is a boolean; `1`, `"true"` or an object is `pipestruct_traveler_corrupt` rather than a live traveler, because reading only `true` would load a document its author meant to revoke.
- `saveTraveler` writes a temp file and renames it, so a crash mid-write leaves the previous document rather than a truncated one that would read as corrupt on the next start.

Loading once is a label, not a control: a process that runs for an hour would keep the authority it read at the start. `watchTraveler({ traveler, path })` returns a guard that `run` passes to the frame, which calls it before every decision. The guard stats the document and parses it only when the file changed, so the cost is a stat per event and a read per edit. The guard is checked when it is built: it needs a traveler handle with an id, a layer, and permission and object lists, a non-empty path, a whole-number interval and a clock function. A guard without those is a refusal at the call, not a `TypeError` at the next event, and a clock that returns anything but a finite number is `pipestruct_bad_usage` before the subtraction. A document that names a traveler with a value that cannot be printed is refused by name through `show`, so a hostile object is `pipestruct_traveler_corrupt` or `pipestruct_revoked` rather than a `TypeError` out of the sentence that explains it.

The guard fails closed in the direction that matters. A document that says `revoked` stops the run. A document that **takes a permission away** stops the run too, with `pipestruct_not_granted`, rather than being ignored: authority already handed to a handle cannot be taken back out of it, so continuing on a grant the file no longer carries would be the one dishonest option. A permission or object name that is not a string is named through `show` in that refusal, so a `Symbol` is `pipestruct_not_granted` rather than a `TypeError` out of the sentence. A document that renames the traveler is refused as `pipestruct_revoked`, because a process cannot become a different tenant mid-run.

The honest limit: the guard checks on an interval (one second by default), so a document edited just after a check holds for up to that interval. Revocation is bounded, not instant, and the bound is a number you can read.

A read that fails is not a read that happened. The guard only advances its stamp once the document was read and agreed with the handle, so a partial write or a file caught mid-copy refuses `pipestruct_traveler_corrupt` on every event until the file parses again, instead of going quiet after the first failure and running on the grant it already holds.

The stamp is the file's mtime, ctime, size and inode. mtime and size are both settable, so a same-length edit with its mtime restored would otherwise be invisible; ctime moves when anything changes and cannot be set from userland, and the inode moves when the document is replaced by a rename, which is what `saveTraveler` does.

## The layer caps the group

A group can grant anything the vocabulary allows. A traveler can only hold what its layer may hold, and a group that grants beyond the layer is refused rather than trimmed, because trimming leaves the group author believing in a permission that does not exist.

| layer | may hold |
|---|---|
| `packs` | observe, decide |
| `adapters` | observe, decide |
| `connectors` | observe, dial |
| `srv` | observe, dial, hold, schedule |
| `services` | observe, hold, schedule |

`admin` appears in no layer. Administration belongs to whoever operates the registry, so no traveler can hold it and no traveler can grant itself anything. That is the difference between a permission system and a suggestion.

## Three sizes, one mechanism

The same four nouns cover the whole range, which is why there is one registry rather than a small one and a large one.

| size | what it looks like | how it is expressed |
|---|---|---|
| **a gate** | one pipe, and a policy that must not be skipped | one object, one group with `observe`, one traveler per pack |
| **a firewall** | a pipe per workflow, an egress bound to one repository | objects per pipe and per repo, `decide` on the pipe, `dial` on one repo, separate travelers |
| **a mesh** | tenants, each with its own pipes, credentials and repositories | one group per tenant, a traveler per layer per tenant, `dial` scoped to the tenant's repos |

A tenant is not a traveler. A tenant is one group membership shared by the travelers that act for it, one per layer. That is how a tenant gets the right authority in each layer and never gets a layer's authority it lacks: the pack traveler can decide and cannot dial, the connector traveler can dial and cannot decide, and both answer to the same group.

## Nothing runs unless it was let in

`runPipe` takes `fabric` and `traveler` together. With a fabric, a pipe with no traveler is refused with `unknown_traveler`, and a traveler without `decide` on `pipe:<id>` is refused with `not_granted`. With no fabric the frame runs unmanaged, and the receipts are identical either way, which is tested rather than assumed.

```js
import { PERMISSION, createFabric } from 'pipestruct';

const fabric = createFabric();
fabric.object({ kind: 'pipe', id: 'memory-sync' });
fabric.object({ kind: 'repo', id: 'acme/brain' });
fabric.group({ id: 'sync', permissions: ['observe', 'decide'], objects: ['pipe:memory-sync'] });
fabric.group({ id: 'sync-egress', permissions: ['dial'], objects: ['repo:acme/brain'] });

const writer = fabric.init({ id: 'sync-pack', layer: 'packs', groups: ['sync'] });
const dialer = fabric.init({ id: 'sync-dial', layer: 'connectors', groups: ['sync-egress'] });

runPipe({ pack, events, rendering, fabric, traveler: writer });
dialer.assert(PERMISSION.DIAL, 'repo:acme/brain');
```

## Location confers nothing

A grant names an object, never a path or a publisher. A pack written outside this repository is granted by the same group, refused by the same code and run by the same harness as one shipped here. There is no first-party privilege to find, which is the property that makes it reasonable to run someone else's pack beside your own.

A mash is the one shape worth naming: it is granted by its members, each asserted separately, so composing packs adds no authority and cannot hide an ungranted one.

## Registry loaded schema

A schema is structural and small on purpose: required fields, and a type per field out of `string`, `number`, `boolean`, `object` and `array`. It is not a validation library. It is the smallest thing that can say "a pack manifest has a name that is a string and an entry that is a string" in a place the contribution cannot reach.

```js
fabric.schema({
  id: 'pack',
  version: 1,
  required: ['schemaVersion', 'name', 'entry'],
  fields: { schemaVersion: 'number', name: 'string', entry: 'string' },
});

fabric.validate({ schema: 'pack/1', value: manifest });
```

Three rules make it a control rather than a suggestion:

- an unregistered schema is refused with `unknown_schema`, so a manifest cannot opt out of the check by citing a version that does not exist,
- a schema that requires a field it does not declare is refused, because that shape can never be satisfied,
- a registry can be loaded from a document, and loading goes through the same checks as declaring by hand, so a shipped registry cannot arrive with a wildcard grant or a grant on an object that does not exist.

This repository publishes through it: `pipestruct stage publish before` loads `pack/1` and validates every shipped manifest before the gate reports success.

## What it refuses

| code | meaning |
|---|---|
| `unknown_object` | a grant or a declaration names an object that was never declared |
| `duplicate_object` | an object is declared twice |
| `unknown_group` | a group is missing, or an include names one that does not exist |
| `duplicate_group` | a group id is declared twice |
| `unknown_permission` | a permission is outside the six |
| `wildcard_grant` | a group asks for every permission or every object |
| `layer_permission` | a group grants what the traveler's layer cannot hold |
| `unknown_traveler` | a fabric run has no traveler |
| `duplicate_traveler` | a traveler id is initialized twice |
| `not_granted` | a traveler lacks the permission, or lacks it on that object |
| `revoked` | a traveler was stopped |
| `unknown_schema` | a value is checked against a schema the registry does not hold |
| `duplicate_schema` | a schema is registered twice at the same version |
| `schema_violation` | a value does not match the loaded shape, a schema contradicts itself, or a field that must be a list or an object is neither. A registry is a document, so a malformed one is refused by name rather than left to throw: `"permissions": null` in a group is this code, not a stack trace |
| `unknown_type` | a schema declares a type outside the structural vocabulary |

## What it is not

Not an identity provider. A traveler id is a label, not an authenticated principal, and nothing here proves who called `init`. The registry decides what a module may touch once it is inside the process. If the process is hostile, the registry is not the thing that saves you.

Not a sandbox. Same as the layers: this stops accidents, lazy privilege grabs and a community contribution that wants a socket it never needed. It does not stop a determined attacker with code execution in the same process.

Not persistent. A registry is built in memory by whoever starts the process. Persisting it, signing it and shipping it between machines is the traveler question, and it is open.
A document is loaded whole or not at all. If a later object, group or schema is refused, every declaration the same document already applied is rolled back before the refusal leaves, so a caller that catches the refusal does not hold a fabric nobody approved.
