### Security
- **A mash is frozen after construction** (`src/mash.mjs`): the composed object was mutable, so a caller that kept it could replace `decide` or `members` after the engine had validated the composition. The mash is now frozen.
- **Test**: `test/mash.test.mjs` attempts to replace `decide` and `members`.
