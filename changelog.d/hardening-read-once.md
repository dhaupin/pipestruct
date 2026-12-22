### Security
- **A budget or cap field that cannot be read is a refusal** (`connectors/github-rest/gate.js`): the shape checks caught a throwing getter and then called `errorText` without importing it, so the refusal path was a `ReferenceError`. The import is wired now.
- **The gate reads a budget and a cap once**: `readBudget` and `readInFlight` copy the fields and every later call uses the copy, so a getter that answers a valid method at the gate cannot answer a different value at the first call.
- **Tests**: `test/subject-budget.test.mjs` and `test/in-flight.test.mjs` cover a throwing getter and a getter that changes after the gate.
