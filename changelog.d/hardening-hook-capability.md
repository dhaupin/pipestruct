### Security

- **A hook capability that is not a string is named without throwing** (`src/hooks.mjs`): `register` checked `may` for a string and then interpolated the value in its refusal, so a `Symbol` capability threw from the explanation. The value is rendered through `show`.
- **Tests**: `test/hooks.test.mjs` holds a `Symbol` capability.
