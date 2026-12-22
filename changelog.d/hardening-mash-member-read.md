### Security

- **A mash member is read once** (`src/hooks.mjs`, `src/mash.mjs`): `packHooks` validated a hook table and returned the original, and the mash then read `pack.hooks` again for every point, so a stateful getter could pass the gate and throw or return a different hook. It also read `pack.id`, `pack.decide` and `pack.appliesTo` unguarded, so a throwing getter was an engine error. The validated hook copy is what `packHooks` returns, and the mash copies the member fields once and uses those copies; a throwing field is `bad_mash`.
- **Tests**: `test/mash.test.mjs` covers a stateful hook getter and throwing `id`/`decide` getters. The own-field rule is unchanged: inherited `appliesTo` is still ignored.
