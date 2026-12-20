# How to work here

`AGENTS.md` at the repo root is the long form of this file: the build, the gates, the test battery and the house rules. Read it first, and read it as the guidance of record. This file exists so a tool that knows `.this` and not this repo finds the pointer without guessing.

The short version:

- `npm test` runs the node test battery. `npm run check` runs the syntax sweep over every module. `npm run lint:docs`, `npm run lint:changelog`, `npm run lint:packs` and `npm run lint:layers` are the gates of record for the prose, the release notes and the pack surfaces.
- `npm run sync` writes the derived surfaces (the docs theme, the docs config, the landing manifest) from `site.config.js`. `npm run sync:check` refuses the drift, so never hand-edit a file whose header says GENERATED.
- A change to what the engine promises goes in `spec/SPEC.md` first, then the engine, then the docs. A refusal is a code in `spec/refusals.json` with a message a caller can act on, never a stack trace.
- Claims in the docs are checked against the shipped artifact. If you cannot run it, do not write it.
