### Security
- **A read and its op are copied once** (`connectors/github-rest/gate.js`): `sendReads` read `entry.id`, `entry.op.method` and `entry.op.path` at validation, then spread the entry for the transport and the receipt. A getter could make one read keyed as `GET` and dialed as `POST`, or return one id for validation and another for the record. Both the read and its op are copied before the key is built.
- **A read whose id, op or method cannot be read is `bad_event`**: those reads were unguarded, so a throwing getter escaped as an engine error.
- **Tests**: `test/response-cache.test.mjs` covers a changing id and method and a throwing id, op and method.
