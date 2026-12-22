### Security

- **A JSON file read is bounded by the bytes it reads, not by the size the stat reported** (`src/refusals.mjs`, `test/refusals.test.mjs`): a file that grew between `statSync` and `readFileSync` was read in full, and a `/proc` file reports size zero while carrying content. The read opens the descriptor, checks that descriptor, and stops one byte past `maxBytes`, so the bound holds even when the path changes under it. `O_NONBLOCK` keeps the open from parking on a FIFO that replaced a regular file.
