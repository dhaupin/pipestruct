### Security

- **A classifier explanation names a non-string key without throwing** (`src/classify.mjs`): `explain()` interpolated the key a provider's `key` function returned, so a `Symbol` or a hostile object was a `TypeError` out of a diagnostic door. A string keeps its wording; anything else goes through `show`.
- **Tests**: `test/classify-core.test.mjs` explains a rule whose key is a `Symbol`.
