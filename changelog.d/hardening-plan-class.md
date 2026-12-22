### Security

- **`planWrites` refuses a classifier answer outside the four operation classes** (`connectors/github-rest/gate.js`): an unknown class matched none of the read, coalescible, squashable or serial filters, so the operation vanished from `calls`, `reads` and `superseded` with no refusal. The plan names the operation and refuses `bad_event` now.
- **Tests**: `test/gate-conformance.test.mjs` covers an undefined class and an invented one.
