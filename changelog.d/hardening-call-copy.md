### Security
- **A call is copied once** (`connectors/github-rest/gate.js`): `sendPlan` read `entry.weight` at the spend, `entry.id` at a deferral and then spread the entry again for the receipt. A getter could spend one price and report another, or defer one id and record another. Each call is copied and frozen before the row is chosen.
- **A call needs an id**: `sendPlan` did not check the id `sendReads` checks, so a custom plan could produce a receipt for an unnamed call. It is `bad_event` now.
- **Tests**: `test/subject-budget.test.mjs` covers a changing weight, a changing id, a missing id, and a throwing weight.
