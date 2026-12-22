### Security

- **`run --trace` checks the file it was given, not only its directory** (`src/verbs.mjs`, `test/cli-exit.test.mjs`): an existing trace path must be a regular writable file. A FIFO or a device used to pass the parent-directory check and then block or fail after the events were decided, which is the record arriving after the effect it was meant to witness. The FIFO case is in `test/cli-exit.test.mjs`.
- The trace section now says six properties, matching the six it lists and the six `audit` checks.
