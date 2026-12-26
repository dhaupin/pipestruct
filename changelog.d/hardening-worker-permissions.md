### Security
- **A worker reads the traveler permissions once** (`src/worker.mjs`): the parent validated `traveler.permissions` and then read it again for the init message, so a stateful getter could pass validation and hand the child an empty grant. `workerPermissions` reads once and returns a frozen copy used by both `runWorker` and `runForeignWorker`.
- **Test**: `test/worker.test.mjs` uses a permissions getter that empties after the first read.
