### Security

- **A worker pack decides on the normalized event** (`src/harness.mjs`, `src/worker.mjs`): `runWorker` and `runForeignWorker` sent the caller's raw event over the wire, while an in-process pack saw `normalize`'s copy. A pack that read `seq` or `key` could decide on `'7'` in the child and `0` in the parent, and the decision was applied to the normalized event. Both worker doors normalize before spawning or writing, so the child and the frame decide on one event.
- **Tests**: `test/worker.test.mjs` runs a pack whose action depends on `seq`, passes a string sequence, and compares the worker receipt with the in-process receipt.
