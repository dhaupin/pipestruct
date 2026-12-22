### Security

- **Every verb in `verbTable` refuses an argument that is not an options object** (`src/verbs.mjs`): each handler destructured its argument, so `verbTable.run(null)` was a `TypeError` from the pattern instead of a `bad_usage` refusal. One wrapper checks the shape for the whole table.
- **Tests**: `test/verbs.test.mjs` drives every verb with `null`, an array, a number and a string.
