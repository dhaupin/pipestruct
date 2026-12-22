### Security

- **`audit` requires all three attribution facts, not just a consumer** (`src/trace.mjs`): a forward carrying `{ consumer }` passed property 5, so a trace that spent an unnamed budget on an unnamed capability read as attributed. A missing consumer, capability or whole-number budget is a LEAKED finding now.
- **Tests**: `test/attribution.test.mjs` covers a consumer-only attribution, and the auditable guard in `test/trace.test.mjs` carries the full shape.
