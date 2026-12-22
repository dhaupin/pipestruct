### Security
- **A custom budget is checked as a shape** (`connectors/github-rest/gate.js`): `sendPlan` and `sendReads` accepted any truthy object and then called `peek`, `spend` or `windowMs`, so a minimal budget failed with a `TypeError` at the first call. The gate requires those three and a `record` that is a function when present.
- **Tests**: `test/subject-budget.test.mjs` refuses a budget missing `peek`, missing `windowMs`, and carrying a non-function `record`.
