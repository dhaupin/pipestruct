### Security

- **A later drop, defer or budget deferral no longer makes an earlier forward stale** (`src/trace.mjs`): property 2 took every coalescible plan as the final write for its key, including a drop that declined the write, a defer that queued it, and a forward that settled as a deferral for budget or pace. A legal run audited as LEAKED with `<key> left <event> unforwarded`. Only a plan that writes or merges counts now.
- **Tests**: `test/harness.test.mjs` covers a later drop, a later defer, and a second forward that the budget defers after an earlier forward.
