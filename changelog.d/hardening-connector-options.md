### Security

- **The GitHub connector destructured its options and coerced its method** (`connectors/github-rest/index.js`): `build` and `send` threw a `TypeError` on a `null` options object, a `Symbol` base threw again on the error path through `String(base)`, and `String(event.payload.method)` let an object with a throwing `toString` reach the frame. Both entry points take `assertOptions`, the base is named through `show`, and a method that is not a string is `bad_event` before it is upper-cased.
- **An event that cannot be printed is a refusal** (`src/harness.mjs`): `normalize` refused a non-object with `String(raw)`, and `String([Symbol()])` throws. It uses `show` now, so the refusal the door promises is the one the caller sees.
- **Tests**: `test/github-connector.test.mjs` and `test/harness.test.mjs` hold the null options, the unprintable base and method, and the array that cannot be printed.
