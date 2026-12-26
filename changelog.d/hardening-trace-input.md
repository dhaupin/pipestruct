### Security
- **A trace input is copied once** (`src/trace.mjs`): `fromJSON` validated the caller's document and returned it by reference, so a stateful getter could answer the marker to the validator and a different document to the audit. The document is copied and frozen first, and every check and the returned value read that copy.
- **Test**: `test/trace.test.mjs` uses a `schema` getter that answers differently on the second read, and the identity assertion is now a deep equality on the copy.
