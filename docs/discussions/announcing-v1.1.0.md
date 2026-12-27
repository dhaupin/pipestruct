---
permalink: discussions/announcing-v1.1.0/
layout: default
title: Announcing pipestruct v1.1.0
description: pipestruct v1.1.0 ships a pack whose decision lives in Python, publishes the worker profile with packstruct 1.4.0, and runs a worker command from the pack it belongs to.
version: 1.1.0
---

# Announcing pipestruct v1.1.0

pipestruct is the engine an extension calls when it needs something dangerous done: the frame holds the credential and the socket, the extension holds an intent. v1.1.0 makes the worker wire a shipped surface rather than an operator technique.

This post describes 1.1.0, which is on the registry as `latest`. The `v1.1.0` tag published it through the OIDC trusted publisher and cut the GitHub release with the same tarball attached.

## A pack decided in Python

`packs/public/pipe-python-rules` is the first shipped pack whose decision does not live in JavaScript. Its manifest names `worker.py` as the entry, `worker.json` runs that file from the pack directory, and `rules.json` holds a table. Coalescible work merges on its key, serial work is paced, and an event no rule matches takes the required fallback.

The engine never imports the Python program. It sends one event at a time over the worker wire and settles the answer itself. `test/worker-wire.test.mjs` holds the shipped pack's receipts to the same table run in process, field for field, so the wire is a boundary rather than a different engine.

The child sees only the init gate and the event. It never receives the budget, the trace, the rendering, the fabric or a credential. The parent decides whether an answer is in the vocabulary, whether the budget covers it and whether a receipt is written.

## The worker profile lands in packstruct

packstruct 1.4.0 publishes SPEC v1.5.0 row 11, the `worker` profile. The entry is still required, relative, inside the pack and a regular file. What changes is who runs it: a worker entry is a host-native program rather than an ES module.

`packstruct lint` reports that entry as the advisory warning `entry-foreign`, and `--deep` leaves execution to this engine rather than importing a file Node cannot read. The warning is honest: a file this repository cannot execute is not a file it can claim to have checked.

## A command runs where the pack lives

A worker command now runs with the pack directory as its working directory. Before this release, `["python3", "worker.py"]` resolved against whatever directory the caller was in, so the documented form worked only from inside the pack. Both `run` and `replay` pass the pack directory, and a direct caller may pass a `cwd` that is validated like every other worker option.

The pack's manifest entry is checked at the same door. A foreign pack with no entry, an entry that leaves the pack, or an entry that is not a regular file is `bad_manifest` before the child exists. The profile changes who runs the entry, not whether the manifest declares one.

## The gates carry the new shape

The pack lint validates `worker.json` with the reader the runner uses. The layer walk treats a directory with `pack.json` as a pack entry, so a worker pack is not silently absent from the tree. The surface scan skips a foreign entry and names why: the child process is its boundary.

Seven packs ship, six of them JavaScript and one behind the wire. The full suite is 960 tests, and the PHP port is exercised in the same run once `php` is on `PATH`.

## The rest of the release

The changelog carries the hardening that landed since 1.0.0: the short worker stream refused before it settles, the event and payload doors held to `bad_event`, the cache flight reading its entry when the flight starts, and the options objects that now refuse a null at every documented door.
