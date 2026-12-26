### Security
- **A rendering is read once** (`src/renderings.mjs`, `src/harness.mjs`): `resolveRendering` read `dials` for the staging gate and again for the unarmed check, so a stateful getter could pass staging with `false` and return `true` once armed. `runPipe` also read `send` and `dials` at validation and again at the effect. Both doors now read once and use a frozen copy.
- **Tests**: `test/tiers-renderings.test.mjs` uses a stateful `dials` getter; `test/harness.test.mjs` uses a `send` getter that disappears after validation.
