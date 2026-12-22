### Security

- **A malformed traveler document is named without throwing** (`src/traveler.mjs`): the schema message interpolated `parsed.traveler` and the revoked message interpolated `parsed.id`, so a JSON object that cannot become a primitive was a `TypeError` out of the refusal. Both go through `show`, and `travelerDocument` names a non-boolean `revoked` the same way.
- **A guard clock that does not return a number is refused** (`watchTraveler`): `now - checkedAt` on a `Symbol` was a `TypeError` at the next event. The guard checks the return before the subtraction.
- **Tests**: `test/traveler.test.mjs` holds a hostile document, a hostile revoked id, a hostile `revoked` value and a `Symbol` clock.
