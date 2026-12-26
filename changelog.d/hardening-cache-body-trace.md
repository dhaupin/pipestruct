### Security
- **A cached body is copied when it is stored** (`src/cache.mjs`): the entry held the caller's body by reference, so a mutation after `set` rewrote a cached answer and the 304 receipt that reused it. The body is copied and frozen with the entry.
- **A trace is append-only** (`src/trace.mjs`): `plan` and `settle` stored the caller's entry and outcome by reference, `entries` returned the live array, and `toJSON` returned a shallow copy whose entries were still live. Every entry is copied and frozen at ingestion, `entries` returns a frozen list, and `toJSON` returns a frozen copy.
- **Tests**: `test/response-cache.test.mjs` mutates a stored body; `test/trace.test.mjs` mutates a planned payload and a settled outcome and proves the trace list cannot be pushed.
