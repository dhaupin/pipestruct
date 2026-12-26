### Security
- **A stage seals its receipts** (`src/stages.mjs`): `done()` returned the live receipt list and every receipt object was mutable, so a caller could rewrite what the stage recorded. The list and each receipt are frozen copies.
- **A narrowed traveler copies its advertised groups and objects** (`src/stages.mjs`): the handle kept the member's arrays, so a later mutation changed the authority the stage said it held.
- **Tests**: `test/stages.test.mjs` rewrites a done receipt and mutates a member's groups and objects.
