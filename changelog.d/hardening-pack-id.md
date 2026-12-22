### Security

- **A pack whose module id is not a string is refused by name** (`src/packs.mjs`): the `bad_pack` message interpolated `pack.id`, so a `Symbol` id threw out of the loader instead of being refused. A string keeps its exact wording; anything else goes through `show`.
- **Tests**: `test/pack-module.test.mjs` loads an entry whose `id` is a `Symbol`.
