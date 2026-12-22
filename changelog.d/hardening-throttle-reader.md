### Security

- **The throttle reader cannot throw on a response it cannot read** (`src/classify.mjs`, `test/classify-core.test.mjs`): a `Symbol` status, a throwing `status` or `headers` getter, or an unreadable clock is `null` rather than a `TypeError` out of `backoffFromHeaders`. The header table has a null prototype, so a `__proto__` header cannot become the table's prototype and hide the header that matters. A transport is extension code, and a reader that throws is a stack where the frame promised a wait or nothing.
