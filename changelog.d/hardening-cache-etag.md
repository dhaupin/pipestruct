### Security

- **A cached etag is checked before it becomes a header** (`src/cache.mjs`, `connectors/github-rest/gate.js`): the cache stored whatever `etag` a response carried, and `withConditional` put it into `If-None-Match` without the control-character check the connector already applied to an event. A response with `\r`, `\n` or NUL could split the next request's headers. The rule is now one exported `UNSENDABLE` expression, checked when an entry is stored and again when a conditional request is built, because a custom cache can hand back anything.
- **Tests**: `test/response-cache.test.mjs` refuses a bad etag at storage, from a response, and from a custom cache before the transport is called.
