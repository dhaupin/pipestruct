### Security

- **A classifier rule with a non-string class is refused without throwing** (`src/classify.mjs`): the unknown-class refusal interpolated `rule.class`, so a `Symbol` was a `TypeError` out of the manifest door. The refusal names it through `show`.
- **Tests**: `test/classify-core.test.mjs` refuses a rule whose class is a `Symbol`.
