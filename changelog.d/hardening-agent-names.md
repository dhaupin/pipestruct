### Security

- **An agent refusal names an unprintable agent or classifier without throwing** (`src/agent.mjs`): `budgetsFor` interpolated `agent.name` in its no-budget refusal, and `assertProvider` interpolated both the agent name and `classifier.id`, so a `Symbol` in either threw from the explanation. Both are rendered through `show`.
- **Tests**: `test/agent-runtime.test.mjs` holds an unprintable agent name and classifier id.
