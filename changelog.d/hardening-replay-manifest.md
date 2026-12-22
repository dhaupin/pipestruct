### Security

- **A foreign pack's replay reads the manifest door, not `.name` off whatever parsed** (`src/verbs.mjs`): `run` validated a foreign `pack.json` after pass 49, but `replay` still did `readJsonFile(...).value.name`, so a `null` manifest was `TypeError: Cannot read properties of null` (exit 70) instead of `bad_manifest`. Both paths share one `manifestName` helper now.
- **Tests**: `test/worker-wire.test.mjs` replays a foreign pack whose `pack.json` is `null` and `{}` and asserts a refusal with no stack.
