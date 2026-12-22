### Security

- **The traveler document, the ledger count and a worker spec use the bounded regular-file read** (`src/traveler.mjs`, `src/ledger.mjs`, `src/worker.mjs`): each read its JSON with `readFileSync`, so a FIFO blocked the process and a device streamed without end, and the size was whatever the path reported. All three go through `readJsonFile` now, so a non-regular file is a named refusal before any grant, quota or command is read. `test/traveler.test.mjs`, `test/ledger.test.mjs` and `test/worker-wire.test.mjs` hold the device case.
