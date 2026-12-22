### Security

- **A refusing table rule names a non-string event id without throwing** (`src/table.mjs`): the refusal detail interpolated `event.id`, so a `Symbol` or a hostile object was a `TypeError` out of a rule that exists to refuse. A string keeps its wording; anything else goes through `show`.
- **Tests**: `test/table.test.mjs` refuses an event whose id is a `Symbol`.
