### Security

- **A cache key or entry that cannot be read is a refusal** (`src/cache.mjs`): `keyOf` and `set` spread caller and transport objects without a guard, and `now()` was called unguarded, so a throwing getter or proxy trap escaped as an engine error. Both copies and the clock are guarded as `bad_event`.
- **Tests**: `test/response-cache.test.mjs` refuses an unreadable key, an unreadable subject, an unreadable entry and a throwing clock.
