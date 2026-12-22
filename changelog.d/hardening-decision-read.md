### Security

- **A decision that cannot be read is a refusal** (`src/contract.mjs`): `assertDecision` spread the decider's raw object without a guard, so a getter or an `ownKeys` trap that threw escaped as an engine error instead of `bad_decision`. The copy and the extra copy are guarded, because both are extension code's fields.
- **Tests**: `test/contract.test.mjs` refuses a proxy whose `ownKeys` throws, a throwing `reason` getter, and an extra whose copy throws.
