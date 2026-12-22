### Security

- **An event payload is frozen all the way down** (`src/contract.mjs`, `test/harness.test.mjs`): the freeze stopped at a fixed depth, so a value nested deeper than sixteen stayed writable after the record named it. The walk is iterative and has no depth cut now, so a deep payload cannot overflow the stack and a nested value cannot be rewritten.
- **A nested value that cannot be read during the freeze is a refusal** (`src/contract.mjs`, `test/harness.test.mjs`): a getter on a nested payload property threw a `TypeError` or the getter's own error from the freeze. The read is guarded and refuses `bad_event` with a printable detail.
