### Security

- **A settle with no plan is an effect nobody decided** (`src/trace.mjs`): `audit` walked `plan` entries for every property, so a trace could carry a `settle` for an event that was never planned and still report HELD. Property 1 reports the orphan now, because the trace records a decision before every effect.
- **Tests**: `test/trace.test.mjs` records one planned and settled event plus a second settle with no plan, and asserts the audit names the orphan.
