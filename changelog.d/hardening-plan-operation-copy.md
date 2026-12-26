### Security
- **A plan operation and the classifier answer are copied once** (`connectors/github-rest/gate.js`): `planWrites` read `operation.id` and `operation.method` once for the check and again for the event, and read the classifier's `class` once for the route and again for the record. A getter could make the plan classify one write and record another. Both the operation and the answer are copied before use.
- **A `sendPlan` call freezes its op and headers**: the top-level call was frozen but `op` and `headers` were shared with the caller and mutable, so a transport could rewrite the call after the spend. The nested objects are copied and frozen now.
- **An unreadable operation, classifier answer, op or headers is `bad_event`**: those reads were unguarded and escaped as engine errors.
- **Tests**: `test/subject-budget.test.mjs` covers a changing id and method, a throwing id and classifier class, and frozen op and headers.
