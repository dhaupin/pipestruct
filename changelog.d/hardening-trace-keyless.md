### Security

- **A keyless plan is not grouped under `undefined`** (`src/trace.mjs`): `audit` tested `plan.key !== null`, so a plan that omitted its key was treated as one group named `undefined`. Two keyless plans with descending sequence produced a false ordering finding, and keyless coalescible plans entered the last-write-wins check. The two per-key properties now skip a missing key as well as `null`.
- **Tests**: `test/trace.test.mjs` audits two keyless plans with descending sequence and expects no property 6 finding.
