### Security

- **A trace plan entry is checked before audit compares it** (`src/trace.mjs`): `fromJSON` accepted any `key` and any `seq`, and `audit` compares both. A `Symbol` key reached the finding that names the key and threw on the template, and a `Symbol` seq threw on `<`. A plan key is a non-empty string or nothing and a seq is a whole number, both `trace_missing` at the same door that checks the marker.
- **Tests**: `test/trace.test.mjs` holds an empty key, a `Symbol` key, a `Symbol` seq and a fractional seq.
