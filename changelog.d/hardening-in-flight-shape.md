### Security
- **A custom in-flight cap is checked as a shape** (`connectors/github-rest/gate.js`): `sendPlan` and `sendReads` accepted any truthy cap and then called `acquire`, `release` or `waitSeconds`, so a minimal cap failed with a `TypeError` at the first call. The gate requires all three, with a positive finite wait.
- **Tests**: `test/in-flight.test.mjs` refuses a cap missing `acquire`, missing `release`, and carrying a `NaN` wait at both gates.
