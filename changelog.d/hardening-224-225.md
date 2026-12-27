### Security
- **The Python child rejects JSON constants that are not JSON** (`ports/python/pipestruct/worker.py`): Python's `json` accepts `NaN` and `Infinity` by default, so a table carrying one reached the wire as a value the JavaScript parent cannot parse. The child now parses with a constant rejector and serializes with `allow_nan=False`; a decision it cannot serialize is a `worker_protocol` refusal. A table carrying `NaN` is now `bad_manifest`, the same answer the JavaScript reader gives.
- **A worker event list is copied before it is read** (`src/worker.mjs`): a list whose `length` or index trap throws was a parent `TypeError`. The list is read once behind a guard, holes are refused, and the copy is what `normalizeEvent` sees.
### Fixed
- **Tests**: `test/port.test.mjs`, `test/worker-wire.test.mjs`; `spec/SPEC.md`, `spec/worker.md` and `docs/reference/runtime.md` record the rules.
