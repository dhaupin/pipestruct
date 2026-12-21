# pipe-tree-squash

Many writes of one tree become one commit with an identical result. The merge is by meaning, not by time.

- **Applies to** `squashable` events.
- **Merges** every write to a key with `mergeMode: 'squash'`, then forwards one commit per tree at the flush.
- **Refuses a serial operation** with `squash_refused`. Two comments cannot become one without lying, so a serial event that reaches this pipe is refused rather than merged.

Use it for a directory of markdown or a generated tree where the final state is the only thing that matters, and never for an operation that has to happen in order.
