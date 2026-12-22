### Security

- **An ordering check refuses an event with no sequence instead of reporting it ordered** (`src/levers.mjs`): `orderPerKey` compared `seq` values it never validated, so a queue with no sequence numbers returned `{ ok: true }`, and a `Symbol` was a `TypeError` out of the comparison. A non-integer `seq` is `pipestruct_bad_event` now.
- **Tests**: `test/doors.test.mjs` refuses a missing `seq` and a `Symbol` `seq`.
