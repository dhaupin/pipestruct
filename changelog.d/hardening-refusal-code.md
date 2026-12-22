### Security

- **A refusal code that is not a string is named without throwing** (`src/refusals.mjs`): `PipeRefusal` handled an unprintable detail but still interpolated an unregistered code, so `refuse(Symbol('code'))` was a `TypeError` from the last door. The code is rendered through `show`, and a registered code is still the same string it always was.
- **Tests**: `test/refusals.test.mjs` holds a `Symbol` and a `BigInt` code.
