### Security

- **A text read is bounded and regular-file only, and the agent, surface and lint doors use it** (`src/refusals.mjs`, `src/agent.mjs`, `src/surface.mjs`, `src/lint.mjs`): `readTextFile` shares the descriptor read with `readJsonFile`, so an agent definition, a pack source and a package.json lookup cannot park on a FIFO or stream a device. The surface scan records a non-regular entry as unreadable instead of blocking, and `lintPacks` reads a manifest through `readJsonFile`. `test/agent-schema.test.mjs` and `test/surface.test.mjs` hold the device case.
