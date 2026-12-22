### Security
- **A single subject is read once and must name a kind** (`connectors/github-rest/gate.js`): `subjectRow` read `subject.kind` and `subject.value` on every call, so a getter could spend one plan from a token row and then an account row. It copies the pair before the plan is walked and refuses a subject with no kind.
- **A call subject that cannot be read is `bad_event`**: `entry.subject`, its `kind`, a `subjects` function, and a `subjects` table were read without a guard, so a throwing getter escaped as an engine error.
- **Tests**: `test/subject-budget.test.mjs` covers a changing subject, a throwing subject and call subject, and a subject with no kind.
