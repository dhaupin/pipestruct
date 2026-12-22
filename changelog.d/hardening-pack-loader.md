### Security

- **A pack entry whose fields cannot be read is `bad_pack`** (`src/packs.mjs`): the loader read `pack.decide`, `pack.id` and `pack.hooks` directly and spread the module again at the end, so a throwing getter in the entry escaped as an engine error. The entry is copied once behind a guard, the copy is what the loader checks, and a throwing hook export is `hook_capability`.
- **A pack entry that fails to import is `bad_pack`, not an engine error** (`src/packs.mjs`): `await import` and `module.default` were outside a guard, so a syntax error, a top-level throw or a throwing export getter became exit 70 on a file the caller named. Both are refused by name now.
- **Tests**: `test/pack-module.test.mjs` covers throwing `id` and `hooks` getters, and an entry that does not parse.
