### Security

- **A traveler refusal names a non-string permission or object without throwing** (`src/fabric.mjs`): `traveler.assert` interpolated both arguments, so a `Symbol` was a `TypeError` out of the refusal it was trying to write. Each goes through `show` now.
- **Tests**: `test/fabric.test.mjs` refuses a `Symbol` permission and a `Symbol` object name.
