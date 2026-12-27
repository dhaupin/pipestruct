---
permalink: discussions/announcing-v1.1.1/
layout: default
title: Announcing pipestruct v1.1.1
description: pipestruct v1.1.1 makes the pack lint see the manifest and entry shapes the loader already refuses.
version: 1.1.1
---

# Announcing pipestruct v1.1.1

pipestruct v1.1.1 is a patch on the pack gate. It fixes two shapes that the lint walked past while the loader refused them.

Both are the same failure in different places: a rule enforced at the door it was written for and nowhere else. In each case the runtime was safe, because the loader and the CLI refused the pack. The problem was the report. A clean tree named a pack that could not start.

## A pack entry has to be a file

The manifest check proved that `entry` existed and stayed inside the pack. It did not prove the shape the runner opens. A directory or a FIFO named by `entry` passed `pipestruct lint` as `HELD` while `pipestruct run` refused the same pack as `bad_manifest` because the entry was not a regular file.

The lint now calls `statSync` on the resolved target and refuses anything that is not a regular file. A symlink that resolves to a regular file inside the pack still passes, and a link that leaves the pack is still refused by the real path check.

## A manifest has to be visible

The walk recognized a pack when `pack.json` was a regular file. `Dirent.isFile()` is false for a symlink, a directory, a FIFO and a device, so a directory that held `pack.json` as one of those was walked past. A tree with one good pack and one malformed manifest reported the good pack and said nothing about the other.

The walk now treats any entry named `pack.json` as the manifest marker and lets the manifest read speak. That read already refuses a link, a directory, a device and a FIFO with the code the loader uses.

## What does not change

There is no new pack surface, no new wire and no new vocabulary. The shipped Python pack and the worker profile are unchanged. The two fixes are in `src/lint.mjs`, and each has a regression test in `test/lint-cli.test.mjs` plus the matching CLI case in `test/worker-wire.test.mjs` for the entry shape.

The full suite passes at 962 tests. The fragment files for both fixes are folded into this release by `version:set`, which is the only writer of the version and the changelog date.
