### Security

- **A typed array in an event is a refusal, not a `TypeError` from `Object.freeze`** (`src/contract.mjs`, `test/harness.test.mjs`): a payload the frame could not freeze escaped `normalize` as a stack. `deepFreeze` names it as `bad_event` now, because a payload is a JSON value and JSON has no typed array.
- **A table refusal reason is a non-empty string** (`src/table.mjs`, `test/table.test.mjs`): a reason that was an object with no prototype reached the refusal detail through template interpolation, which threw a `TypeError` from the error path. The table refuses that rule as `bad_manifest` when it is built.
- **A JSON file read is bounded** (`src/refusals.mjs`, `test/refusals.test.mjs`): a caller-named file was read whole, so a large file could exhaust memory before any refusal. `readJsonFile` refuses a file over 64 MiB by default with the verb's own code, and accepts a positive whole `maxBytes` for another bound.
