### Security
- **A squash id is a name** (`src/levers.mjs`): `squash(events, {id: 7})` put a number in the merged event's identity. A non-empty string or nothing is the rule now.
- **A lever reads each event once** (`src/levers.mjs`): squash and coalesce compared `class` and read `id` or `key` from the caller's object, so a stateful getter could pass the class check and name a different group. The inputs are copied once; a pace and a deferral copy before adding their schedule fields, so a throwing event field is `bad_event` instead of a `TypeError`.
- **A table event is copied before matching** (`src/table.mjs`): a throwing event getter was a `TypeError` out of `decide`; it is `bad_event`.
- **A classifier manifest and operation are guarded** (`src/classify.mjs`): a throwing manifest or operation getter was a `TypeError`; it is `bad_manifest` or `bad_event`.
- **A fabric declaration is copied through one guard** (`src/fabric.mjs`): object, group, traveler, schema and validation declarations all use `copyShape`, so a throwing getter is `schema_violation`.
- **A layer source that cannot be read is a finding** (`src/layers.mjs`): `lintLayers` and `lintCore` threw `EISDIR` or `EACCES` from the gate that exists to report findings.
- **A record meta field read is guarded** (`src/records.mjs`): a throwing `forge` or `action` getter is `schema_violation`.
- **An agent gate read is guarded** (`src/agent.mjs`): a throwing gate, budget `limit` or `window` is `bad_manifest` in `budgetsFor` and `assertStageAllowed`.
- **Tests**: `test/levers.test.mjs`, `test/table.test.mjs`, `test/classify-core.test.mjs`, `test/fabric.test.mjs`, `test/layers.test.mjs`, `test/records.test.mjs` and `test/agent-runtime.test.mjs`; `spec/SPEC.md` states the lever rule.
