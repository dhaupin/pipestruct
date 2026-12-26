### Security
- **A cache entry is copied once** (`connectors/github-rest/gate.js`): a custom cache decides what `run` hands back, and `sendReads` read `cached.body` and `cached.status` once for the store and again for the 304 receipt. A getter could make the receipt name a body or status the cache did not hold. Each entry is copied and frozen before use, and a non-object entry is `bad_event`.
- **Tests**: `test/response-cache.test.mjs` drives a cache entry whose body and status getters change on every read and asserts each is read once.
