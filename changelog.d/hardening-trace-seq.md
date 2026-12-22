### Security

- **A plan without a sequence is refused** (`src/trace.mjs`): `fromJSON` checked `seq` only when it was present, so a trace could omit it and `audit` property 6 would skip the per-key ordering check and report the run as ordered. The whole-number sequence is required now, as `spec/trace.md` and the pipe contract already said.
- **Tests**: `test/trace.test.mjs` refuses a plan with a key but no `seq` through both `fromJSON` and `audit`.
