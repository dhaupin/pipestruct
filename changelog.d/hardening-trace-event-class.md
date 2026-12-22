### Security

- **A plan names its event and class** (`src/trace.mjs`): `fromJSON` checked a plan action, key and sequence but not `event` or `class`, so a trace with no class skipped the coalescible last-write check and an unnamed settle could not be mapped to a decision. The door requires a non-empty event on every entry and a plan class from the four operation classes, and `audit` reports the orphan settle from the previous pass.
- **Tests**: `test/trace.test.mjs` refuses a plan with no event, an empty event, no class and an unknown class, plus a settle with no event.
