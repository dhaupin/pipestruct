### Security

- **An output path that is not a regular file is refused, not opened** (`src/refusals.mjs`): `writeBytesFile` used `writeFileSync`, so a `--out`, `--location` or trace path naming a FIFO with no reader parked the CLI after the decision was made. The write now opens with `O_NONBLOCK`, checks the descriptor with `fstat`, and refuses a device or a FIFO as `bad_usage`; a regular file is written in a loop so a short write cannot truncate the record.
- **Tests**: `test/doors.test.mjs` writes to a FIFO in a child process with a timeout, and confirms a regular file still round-trips.
