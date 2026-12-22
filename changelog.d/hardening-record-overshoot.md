### Security
- **A call the forge answered is counted past a full row** (`src/budget.mjs`, `connectors/github-rest/gate.js`): `sendReads` ignored a false return from `spend` after a conditional read was answered `200`, so the call happened and vanished from the count. `record` accounts a call already made, and the read path uses it.
- **Tests**: `test/subject-budget.test.mjs` records one call past a cap of one, and `test/response-cache.test.mjs` proves a conditional `200` is counted.
