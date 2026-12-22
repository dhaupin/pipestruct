### Security

- **An unknown registry id is refused even when it cannot be stringified** (`src/registry.mjs`): `get` called `String(id)` on the error path, so a null-prototype object threw a `TypeError` instead of the `revoked` refusal. The refusal names the value through `show`, and `test/registry.test.mjs` holds the case.
