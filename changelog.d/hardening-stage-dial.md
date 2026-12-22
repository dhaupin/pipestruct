### Security

- **A pipe in `request/before` no longer dials through a dialing rendering** (`src/harness.mjs`): the stage matrix was enforced for `request/after` only, so a before pipe handed `http` or `forge` called the wire in the phase that has nothing left to refuse. The rendering is refused as `stage_refused` before the first event is planned.
- **The stage's narrowed traveler is the one the pipe uses** (`src/harness.mjs`): a caller-supplied traveler replaced it, so a receipt could name a traveler the stage never narrowed. The stage authority wins now.
- **Tests**: `test/stages.test.mjs` proves the rendering is never called in before and that attribution names the stage traveler.
