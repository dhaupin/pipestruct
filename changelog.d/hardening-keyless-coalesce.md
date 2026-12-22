### Security

- **Two keyless coalescible writes no longer share one call group** (`connectors/github-rest/gate.js`): `planWrites` matched members by `member.key`, so every keyless write fell into a group named `null`, both calls carried the same id, and each `from` list claimed every source. The group is `key ?? id` now, matching `coalesce`.
- **Tests**: `test/gate-conformance.test.mjs` proves two keyless writes become `call:a` and `call:b` with their own sources.
