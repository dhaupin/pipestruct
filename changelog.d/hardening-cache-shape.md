### Security

- **A cache is checked for every method the read path calls** (`connectors/github-rest/gate.js`): `sendReads` accepted a cache with only `key` and `run`, then called `get` and `set`, so a custom cache failed with a bare `TypeError` instead of `bad_event`. The door requires all four methods.
- **Tests**: `test/response-cache.test.mjs` refuses a cache missing `get`, missing `set`, and missing both.
