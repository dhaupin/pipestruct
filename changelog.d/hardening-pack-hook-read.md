### Security

- **A pack hook table is read once** (`src/packs.mjs`): the loader validated `Object.entries(entry.hooks)` and then spread `entry.hooks` again at the end, so a stateful getter could pass the gate and throw or return a different hook when the result was built. The validated entries are copied into `hooks` and that copy is what returns.
- **Tests**: `test/pack-module.test.mjs` loads a pack whose hook getter throws on its second read and gets the validated hook, not an engine error.
