### Security

- **A foreign pack with a malformed `pack.json` refuses instead of crashing `run`** (`src/verbs.mjs`): the `worker.json` branch skipped the loader's manifest check and read `.name` off whatever `pack.json` parsed to, so `null` was a `TypeError` out of the verb. A non-object or nameless manifest is `pipestruct_bad_manifest` before the child is spawned.
- **Tests**: `test/worker-wire.test.mjs` covers `null` and a manifest with no name, and asserts the refusal is not an engine error.
