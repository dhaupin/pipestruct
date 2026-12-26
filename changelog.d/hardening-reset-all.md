### Security
- **A whole-table budget reset is explicit** (`src/budget.mjs`, `scripts/soak.mjs`): the one-hundred-forty-first pass made a null reset a refusal, which is right for a subject, but the soak used that call for a window boundary and CI caught the break. `resetAll()` is the named clear, so a missing subject cannot refund a quota while a window can still turn over.
- **Tests**: `test/subject-budget.test.mjs` covers `resetAll` and the null refusal.
