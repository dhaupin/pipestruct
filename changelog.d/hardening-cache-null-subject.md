### Security

- **A response cache key refuses a subject with no value** (`src/cache.mjs`, `test/response-cache.test.mjs`): `subjectKey` returns `null` for a declared kind with no value, and the cache serialized that `null` into the key, so every caller that omitted a value shared one row. `sendReads` already refused the same input at its door; the cache now refuses it at the door it opens. A key is a tenant, and a tenant with no name is every tenant.
