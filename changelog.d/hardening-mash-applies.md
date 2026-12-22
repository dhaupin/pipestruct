### Security

- **A throwing member `appliesTo` is a refusal** (`src/mash.mjs`): the predicate is member code the mash calls twice, and a throw escaped as an engine error. It is `bad_mash` now, while a member's own refusal keeps its code.
- **Tests**: `test/mash.test.mjs` refuses a member whose predicate throws, at both `appliesTo` and `decide`, and preserves a refusal thrown by a member.
