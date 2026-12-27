# The worker wire, `worker: 1`

A pack's `decide` may live in another process, and that process may be written in another language. This document is the wire between them, written before the code so the boundary is a decision rather than an accident.

The parent normalizes an event before it writes the wire, so the child decides on the event the frame records, with a whole-number sequence and a key that is a non-empty string or nothing. A sandboxed pack and the same pack in process see one event, not two. The split is the whole point. The child answers **what to do with one event**. The parent decides **what that answer is allowed to mean**: whether the verdict is in the vocabulary, whether the action is in the vocabulary, whether the budget covers it, whether a deferral has a maximum age, whether the receipt is written. A child that lies about its decision produces a different decision, never a different record.

## Framing

JSON Lines over stdin and stdout: one object per line, no trailing whitespace requirements, blank lines ignored. The parent writes the request stream and closes stdin; the child writes the response stream and exits.

```text
parent -> child    {"kind":"init", "worker":1, "role":"packs", "permissions":["observe","decide"], "pack":"<opaque label>"}
parent -> child    {"kind":"event", "event":{...}}
parent -> child    {"kind":"event", "event":{...}}
                   ... one per event, then EOF

The wire is JSON, not JavaScript or Python notation: `NaN` and `Infinity` are not values a line may carry, and the Python child rejects them at parse time rather than emitting a line the JavaScript parent cannot parse. A decision the child cannot serialize is `worker_protocol`.

The frame is newline-delimited JSON in both directions, so an event the parent cannot serialize - a cycle, a `BigInt` - is refused as `bad_event` naming the event **before the child is spawned**, rather than thrown out of `JSON.stringify` with no operation attached to it. A payload a wire cannot carry is not a payload a child can be asked about.
child  -> parent   {"kind":"ready", "worker":1, "id":"pipe-write-coalesce"}
child  -> parent   {"kind":"decided", "decision":{"verdict":"HELD","action":"merge","reason":"..."}}
child  -> parent   {"kind":"refused", "code":"bad_manifest", "detail":"..."}
```

A traveler handle that carries `permissions` in any shape but a list of non-empty names is refused by the parent before the process exists.

`init` is first and is a gate, not a formality. A child that does not understand the role, or that needs a permission it was not granted, must answer `refused` with `worker_role` and exit non-zero. The parent kills the process on timeout, so a child that never answers cannot hold a run open.

`ready` carries the pipe id the child believes it is serving. The parent compares it with the manifest name and refuses `worker_mismatch` on disagreement, because the registry granted a name and a worker that answers to another name is not the pack that was allowed. An id or a worker version that cannot be printed is named through `show`, so a hostile value is `worker_mismatch` or `worker_protocol` rather than a `TypeError` in the parent, and a child's own fault detail names its id the same way. A non-string or empty id is refused before `ready`, because turning it into a string could let it wear the manifest name.

A child writes its lines synchronously before it exits. A decision queued on a pipe and a later `process.exit` can leave the refusal that caused the exit off the wire, so the child does not rely on the runtime to flush.

`worker: 1` is the contract marker, in both directions: the parent sends it in `init`, the child echoes it in `ready`. A child that speaks a different version is refused as `worker_protocol` rather than being guessed at. Additive fields inside a version are fine; a changed shape is a bump.

## What the child never sees

The child receives one event and the permissions it was granted. It never receives:

- the budget, the ledger, or any count;
- the trace, the receipts, or the clock;
- the rendering, the transport, or a credential;
- the fabric, the traveler, or the registry document;
- the parent's environment. The child gets `PATH`, `HOME`, `LANG`, `LC_ALL`, `TMPDIR`, `TEMP`, `TMP` and the Windows system names, and nothing else, so `process.env` is not a second copy of every credential the parent holds;
- the other events.

That list is the boundary. A decision that needs the budget is a decision the child cannot make, by construction, which is why the frame settles budget, coalescing, deferral and pacing itself. The child cannot spend, cannot dial, and cannot record. `docs/reference/runtime.md` has the same table from the parent's side.

This is a capability boundary, not a memory sandbox: the child runs as the same user on the same machine, so it can read what that user can read. What it cannot do is reach the frame's state, because none of it is in the child's process and none of it is in the protocol.

## What the parent checks

| the child says | the parent does |
|---|---|
| a verdict outside the vocabulary | `worker_protocol`, naming the value |
| an action outside the vocabulary | `worker_protocol`, naming the value |
| a line that is not JSON | `worker_protocol` |
| a line that is JSON but not an object (`null`, a number, a string, an array) | `worker_protocol`, naming the line, in both directions |
| a first line that is not `ready` | `worker_protocol`, unless the first line is the child's own `refused` |
| a kind other than `ready`, `decided`, `refused` or `done`, or any message after `done` | `worker_protocol` |
| more or fewer `decided` lines than `event` lines | `worker_protocol`, with both counts, before anything is settled |
| `ready` with another id, no id, an empty id or a non-string id | `worker_mismatch` |
| `ready` with another worker version | `worker_protocol` |
| nothing before the timeout | `worker_timeout` |
| a non-zero exit with no output | `worker_failed` |
| a non-zero exit after output | `worker_failed`, because the run did not finish |
| a fault in `appliesTo`, not a refusal | `worker_failed`, naming the pack and the predicate |
| a thrown value whose `code` or `detail` getter throws | `worker_failed`, because the fields are read behind a guard |
| `refused` | re-raises that code, if the file carries it |

An unregistered code from a child becomes `unregistered_code` like any other invention, so a child cannot mint vocabulary.

## Parity

A run whose decisions come from a worker must produce **the same receipts** as a run whose decisions came from the same answers in process. Same fields, same order, same `attribution`, same `at`. That is the test, and it is the only thing that makes "the pack may live elsewhere" a claim rather than a hope: if the receipts differ, the frame is doing something in the child's process that it should be doing in its own.

## What the child may be

Any executable that speaks the wire. The caller supplies the argv, and the label travels in `init.pack`, so a child is free to interpret it as a module path, a directory, or an environment name; the pipe id in `ready` is the only thing the parent checks against its own record. `src/worker-child.mjs` is this repository's own child; `ports/python/pipestruct/worker.py` is a second one, and the pair is what proves the wire is a contract rather than a description of Node. `test/worker-wire.test.mjs` runs the second child through this engine and compares the receipts field for field.

## Naming a child in a pack directory

A pack directory declares its child in `worker.json`, beside `pack.json`:

```json
{ "command": ["python3", "worker.py"], "label": "rules.json" }
```

`command` is argv, not a shell string: no quoting rules, no shell, nothing to escape. It runs with the pack directory as its working directory, so `python3 worker.py` names the file beside the manifest rather than a file in whatever directory the caller happened to be in. `label` is optional and resolved against the pack directory; without one the child receives the directory itself. A label that resolves outside the pack directory, whether by `..`, an absolute path or a symlink, is `bad_manifest`: the pack directory is the unit of trust, and a child beside the pack is not the pack. `pack.json` still names the pipe, so the registry gate, the id check and the refusal vocabulary are the same as they are for a JavaScript pack.

`worker.json` is this engine's transport and not part of the pack manifest, so it is not in packstruct's schema: a port reads `pack.json` and ignores the wire. The manifest still declares `entry`, and that entry is required, relative, inside the pack and a regular file. For a worker pack the entry is the host-native program or decision source the child runs, not an ES module. packstruct 1.4.0 publishes that as the `worker` profile (SPEC v1.5.0 row 11, `profiles/worker.md`): `packstruct lint` reports `entry-foreign` as an advisory warning, and `--deep` leaves execution to this engine. `packs/public/pipe-python-rules` is the shipped instance: its entry is `worker.py`, its `worker.json` runs that file from the pack directory, and its `rules.json` is the decision table. The gate never imports the entry, and the runner checks the declaration with the same reader the lint uses.

A child that needs a file beside itself reads it through the label, which is resolved against the pack directory. A command path is relative to that directory too, so a pack with `["python3", "worker.py"]` runs the same file from any caller's working directory. A relative command is not a second way to name a file outside the pack: the working directory bounds it, and a label still cannot leave the pack.

## Replay

`replay` dispatches on `worker.json` the same way `run` does, so a trace recorded from a foreign pack replays through the same child. The determinism claim then covers the wire rather than only the in-process path, and `mode: 'simulate'` reaches the trace so the record says which it was.

## Not covered in `worker: 1`

- **One process per run.** The wire has no pooling and no backpressure beyond the timeout. A long-lived worker that serves many pipes is a later version, and it needs a session id before it needs anything else.
- **No streaming decisions.** One `decided` per `event`, in order. A child that answers out of order is `worker_protocol`, and so is a child that answers more or fewer times than it was asked: the parent matches answers by position, so a surplus would shift every later answer onto the wrong event, and a short stream used to settle the answers it did send before the missing one was found. The parent compares the two counts before it settles a single decision.
- **No child-to-parent calls.** The child cannot ask the frame anything. A decision that needs more than the event is a decision that belongs in the parent.
