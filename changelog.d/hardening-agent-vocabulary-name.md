### Security

- **An agent definition names a non-string tool, stage or permission mode without throwing** (`src/agent.mjs`): the unknown-value refusals interpolated the value, so a `Symbol` was a `TypeError` out of the manifest door. Each refusal goes through `show` now.
- **Tests**: `test/agent-schema.test.mjs` refuses a `Symbol` tool, stage and permission mode.
