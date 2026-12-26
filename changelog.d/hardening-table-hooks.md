### Security
- **A table pack copies its answers and properties** (`src/table.mjs`): `packFromTable` kept the declaration's `properties` array and nested `extra` objects by reference, so a later mutation of the manifest changed what the loaded pack decided. Answers, the fallback and the property list are copied and frozen at load time.
- **A pack hook table is read once** (`src/hooks.mjs`): `runPackHooks` read `pack.hooks` at every point, so a stateful getter could pass the loader's validation and return a different function on the next call. The validated table is cached per pack object and every point uses it.
- **Tests**: `test/table.test.mjs` mutates a declaration after load; `test/hooks.test.mjs` uses a getter that would answer differently on the second read.
