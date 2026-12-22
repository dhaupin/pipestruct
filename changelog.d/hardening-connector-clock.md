### Security

- **A connector clock, max age and backoff are checked before a call** (`connectors/github-rest/gate.js`): `sendPlan` and `sendReads` read `at`, `maxAgeMs` and `backoff` straight into `Math.floor`, `Math.max` and a call. A `Symbol` clock was a `TypeError` after the transport had already answered, a `Symbol` max age was a `TypeError` on the deferral path, and a null backoff was a `TypeError` at the call. All three are `bad_event` at the door now.
- **A subject kind a refusal cannot print is named through `show`**: the mismatch and no-value messages in `subjectRow` used a template literal on `kind` and `subject.kind`, so a `Symbol` from a hand-written plan threw instead of refusing.
- **Tests**: `test/gate-conformance.test.mjs` holds the three options on both entry points.
