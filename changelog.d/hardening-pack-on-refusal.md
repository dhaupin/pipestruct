### Security

- **A pack's `onRefusal` hook runs now** (`src/harness.mjs`, `ports/python/pipestruct/harness.py`): a pack may declare all four frame points, but the harness called only the global registry at `onRefusal`, so a pack that declared the point watched nothing. The catch block runs the pack's own observer first, scoped to its run, and still swallows a failing observer so the original refusal is what the caller sees.
- **Tests**: `test/hooks.test.mjs` declares a pack `onRefusal` that throws after recording, asserts it sees the refusal code, and asserts the original refusal is unchanged.
