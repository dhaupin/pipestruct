### Security

- **A replay compares the whole decision** (`src/verbs.mjs`): `replay` compared only the plan action, so a pack that changed the verdict, reason or key while still forwarding reported `deterministic: true`. The comparison reads action, verdict, reason and key, because equal actions are not equal decisions.
- **Tests**: `test/replay.test.mjs` replays an unchanged trace, then changes only the reason and asserts the replay reports a disagreement.
