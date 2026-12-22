### Security

- **A pack hook table that cannot be read is a refusal** (`src/hooks.mjs`): `packHooks` read `pack.hooks` and enumerated it without a guard, so a throwing getter or Proxy escaped as an engine error instead of `hook_capability`; `runPackHooks` now refuses a point read that throws as `hook_failed`. A pack's own table is extension code, and extension code fails closed.
- **Tests**: `test/hooks.test.mjs` covers a `hooks` getter that throws.
