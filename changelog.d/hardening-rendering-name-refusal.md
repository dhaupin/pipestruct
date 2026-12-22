### Security

- **A rendering refusal names a non-string rendering name without throwing** (`src/harness.mjs`): the settle loop interpolated `rendering.name`, so a `Symbol` was a `TypeError` out of the refusal it was trying to write. The name goes through `show` now, and a string keeps its wording.
- **Tests**: `test/doors.test.mjs` runs a rendering whose name is a `Symbol` and whose `send` returns nothing.
