### Security

- **A cached response is checked when it is stored** (`src/cache.mjs`): `set` accepted any `status` and any clock result. A `Symbol` status reached the next 304 as `cached.status`, and a clock returning a `Symbol` put an unprintable value in `storedAt`. A status is a whole number from 100 to 599 and the clock is a finite number, both `bad_event`.
- **A custom cache key is a non-empty string** (`connectors/github-rest/gate.js`): `sendReads` passed whatever `cache.key` returned to `get` and `set`, so a custom cache returning a `Symbol` was used as a key. It is refused at the read path now.
- **Tests**: `test/response-cache.test.mjs` holds the bad status, the bad clock and the custom non-string key.
