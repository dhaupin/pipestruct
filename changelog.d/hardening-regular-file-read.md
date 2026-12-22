### Security

- **A JSON file read accepts a regular file only** (`src/refusals.mjs`, `test/refusals.test.mjs`): a FIFO blocked the read forever and `/dev/zero` streamed until memory ran out, because the size check only applied when the path was a file. `readJsonFile` refuses any path that is not a regular file with the verb's own code now.
