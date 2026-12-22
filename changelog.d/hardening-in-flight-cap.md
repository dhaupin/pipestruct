### Security

- **The in-flight table is capped** (`src/levers.mjs`): `createInFlight` kept one row per caller-supplied subject with no bound, so a stream of fresh tokens grew the map for the life of the process. `maxSubjects` defaults to 64 and a new row past it is `budget_exhausted`, never an eviction, because forgetting an open slot is how a cap stops being a cap. The handle is frozen, like every other lever.
- **Tests**: `test/in-flight.test.mjs` proves the cap refuses the next subject and accepts it once a row is released.
