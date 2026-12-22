### Security
- **A response cache crosses the gate as a shape, read once** (`connectors/github-rest/gate.js`): the read path checked `key`, `get`, `set` and `run` and then called them again, so a getter that answered a valid method at the door could answer a different value at the first lookup. `readCache` copies the four fields and the calls use the copy.
- **A cached etag is read once and must be a string**: a non-string was truthy at the budget door and absent from `If-None-Match`, so a full row let a plain read through. It is `bad_event` now.
- **Tests**: `test/response-cache.test.mjs` covers a throwing field, a method that changes after the gate, and a non-string cached etag.
