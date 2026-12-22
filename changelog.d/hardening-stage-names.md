### Security

- **A stage name is built without interpolating a caller's value** (`src/stages.mjs`): `stageName` used `${lifecycle}/${phase}`, so `assertStage(Symbol('ci'), 'before')` threw a `TypeError` instead of refusing `unknown_stage`. Each part goes through `show` when it is not a string.
- **A rendering name and an agent's declared stages are printed safely** (`src/tiers.mjs`, `src/agent.mjs`): `assertRendering('staging', Symbol('http'), { dials: true })` threw on the refusal, and `assertStageAllowed` used `agent.name`, `stageName` and `stages.join` in one template, so a `Symbol` anywhere in a hand-written definition threw. All are named through `show`.
- **Tests**: `test/stages.test.mjs`, `test/tiers-renderings.test.mjs` and `test/agent-runtime.test.mjs` hold the unprintable names.
