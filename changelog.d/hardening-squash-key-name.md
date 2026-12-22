### Security

- **A squash names a non-string key without throwing** (`src/levers.mjs`): the merged id interpolated the last event's key, so a `Symbol` or a hostile object was a `TypeError` out of a pure lever. A string keeps `squash:<key>`; anything else goes through `show`.
- **Tests**: `test/levers.test.mjs` squashes an event whose key is a `Symbol`.
