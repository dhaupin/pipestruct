### Security

- **A ready id or worker version that cannot be printed is refused by name** (`src/worker.mjs`): the parent interpolated `ready.worker` and `ready.id`, so a hostile value from the child threw out of the boundary that exists to refuse it. Both are named through `show`.
- **A child fault names a non-string pack id without throwing** (`src/worker-child.mjs`): the `worker_failed` detail interpolated `pack.id`, so a `Symbol` id turned the fault into a child crash with an empty answer.
- **Tests**: `test/worker.test.mjs` holds a hostile ready id and a `Symbol` id on a failing pack.
