### Security
- **A sandboxed appliesTo fault names the predicate** (`src/worker-child.mjs`): the child called `pack.appliesTo` without a guard, so a throw escaped the loop and the parent reported a missing decision as `worker_protocol`. It is `worker_failed` now and names the pack and `appliesTo`; a refusal keeps its own code.
- **Tests**: `test/worker.test.mjs` refuses a sandboxed predicate that throws.
