### Security
- **A record is read once** (`src/records.mjs`): `assertRecord` read `kind`, `payload` and `meta` from the caller's object at each check, so a stateful getter could answer `receipt` to one check and `origin` to the next. The own fields are copied before validation and every check uses the copy.
- **Test**: `test/records.test.mjs` uses a `kind` getter that answers differently on the second read.
