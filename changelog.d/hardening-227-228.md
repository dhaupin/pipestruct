### Security
- **A dangling worker spec no longer runs the pack in process** (`src/verbs.mjs`, `src/packs.mjs`, `src/records.mjs`, `src/worker.mjs`): control-file presence used `existsSync`, which follows a link. A dangling `worker.json` looked absent, so `run` and `replay` loaded the JavaScript pack instead of refusing the wire. Presence is now `lstat` based through `pathExists`, and the noFollow read names the link.
- **The CLI only coerces a count to a number** (`bin/cli.mjs`): every numeric token was parsed as a number, so a file named `12345`, a pack directory whose name was digits, or an action id of digits could not be passed. Only `--budget` is numeric now.
### Fixed
- **A sparse trace entries list or fan-out attempts list is refused** (`src/records.mjs`): `some` and `for...of` skip holes, so a sparse entries list passed the shape check and then read `.phase` on undefined, and a sparse fan-out produced a null attempt in the body with a different attempt count.
- **Tests**: `test/verbs.test.mjs`, `test/cli-exit.test.mjs`, `test/records.test.mjs`; `spec/SPEC.md` and `docs/reference/runtime.md` record the rules.
