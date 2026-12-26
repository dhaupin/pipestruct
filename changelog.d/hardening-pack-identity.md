### Security
- **A run reads the pack once** (`src/harness.mjs`): `runPipe` checked `pack.id` and `pack.decide` and then used `pack.id` again for every receipt, so a stateful getter could pass the gate under one name and write a receipt under another. The run now pins id, decide, members and the validated hook table into a frozen handle.
- **Test**: `test/harness.test.mjs` uses an id getter that changes after the first read.
