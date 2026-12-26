### Security
- **A plan payload is the parsed JSON wire copy, deep frozen** (`connectors/github-rest/gate.js`): `planWrites` kept the caller's payload object while serializing a separate `payloadJson`. A classifier or transport could mutate the object, so the receipt's payload and its serialized bytes disagreed, and a `toJSON` left a function where the wire carried data. The payload is serialized once, parsed back and deep frozen before the classifier sees it.
- **The same copy is used for coalesced and squashed calls**: `call` deep freezes every payload, including the array `squash` builds, so no later stage can rewrite it.
- **Tests**: `test/subject-budget.test.mjs` covers a deep frozen payload, a caller object left untouched, and a `toJSON` payload normalized to the wire value.
