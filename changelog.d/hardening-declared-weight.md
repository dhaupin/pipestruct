### Security

- **A named serial write keeps the weight its rule declared** (`src/classify.mjs`): `namedVerdict` rebuilt the verdict with the default weight of 1, so a client-supplied idempotency key made a five-unit call cost one and the budget undercounted it. The rule's weight and `weighed` now survive the declared key.
- **Tests**: `test/weight.test.mjs` covers a serial rule with `weight: 5` and a declared key.
