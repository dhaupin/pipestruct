### Security

- **A deferral queue entry with no deadline is refused instead of staying live forever** (`src/levers.mjs`): `expire` compared `at` to an `expiresAt` it never checked, so an entry without one was kept for every clock and a `Symbol` was a `TypeError` out of the comparison. A non-integer deadline is `pipestruct_bad_event` now.
- **Tests**: `test/doors.test.mjs` refuses a queue entry with no `expiresAt` and one whose deadline is a `Symbol`.
