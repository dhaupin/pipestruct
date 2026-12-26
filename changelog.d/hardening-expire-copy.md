### Security
- **An expiry returns frozen copies** (`src/levers.mjs`): `expire` returned the input queue's event references, so a caller could rewrite a live or aged-out entry through the result. Both lists are frozen, and each event is copied and frozen.
- **Test**: `test/levers.test.mjs` mutates an expired input event and proves the result did not change.
