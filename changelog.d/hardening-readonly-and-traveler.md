### Security

- **The Python read-only view no longer exhausts the interpreter stack** (`ports/python/pipestruct/contract.py`, `test/port.test.mjs`): `readonly` recursed once per level, so a payload deep enough to be legal JSON was a `RecursionError` in a hook. The walk is iterative now and keeps one proxy for a shared value.
- **The Python read-only view refuses a value that names itself** (`ports/python/pipestruct/contract.py`, `test/port.test.mjs`): a cycle made the recursion endless, and JSON has no cycle. The refusal is `bad_event`, the same code the engine uses when it cannot serialize the payload.
- **A worker traveler permissions is a list of names** (`src/worker.mjs`, `test/pack-module.test.mjs`): a string or a list with an empty or non-string entry was spread into the init message and refused later by the child as `worker_role`, which names the wire instead of the handle. The parent refuses it as `unknown_traveler` before the process exists.
