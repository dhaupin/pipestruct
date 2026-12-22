### Security
- **A member decide that throws is a refusal** (`src/mash.mjs`): the mash called each member's `decide` without a guard, so a throw escaped as an engine error. It is `bad_mash` now and names the member, while a member's own refusal keeps its code and stops the mash.
- **Tests**: `test/mash.test.mjs` refuses a member that throws and preserves a member's refusal.
