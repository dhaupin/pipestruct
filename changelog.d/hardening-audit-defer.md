### Security

- **A legal deferral no longer audits as LEAKED** (`src/trace.mjs`): property 1 required every plan except a merge to settle, but a `defer` is queued rather than effected, so a run whose pack deferred an event produced a false "planned defer and never settled" finding. The property exempts `defer` now, and the comment says why.
- **Tests**: `test/harness.test.mjs` runs a pack that defers, asserts the trace has no settle for it, and asserts `audit` passes.
