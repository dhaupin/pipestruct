### Security

- **A rendering name that is not a string is refused before it is a property key** (`src/renderings.mjs`): `resolveRendering` passed the name to `hasOwnProperty`, so an object that cannot become a primitive threw out of the door that exists to refuse it. The name is checked first and named through `show`.
- **Tests**: `test/tiers-renderings.test.mjs` resolves a hostile name object.
