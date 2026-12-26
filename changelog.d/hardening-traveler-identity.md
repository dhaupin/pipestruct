### Security
- **A run reads the traveler once** (`src/harness.mjs`): the handle's id was checked at the gate and read again for each receipt's attribution, so a getter could name a tenant the gate never approved. The run now pins id and assert into a frozen handle.
- **Test**: `test/harness.test.mjs` uses an id getter that changes after the first read.
