# pipe-write-coalesce

Coalescible writes to one key become one call at the flush. The last write wins.

- **Applies to** `coalescible` events.
- **Merges** every write to a key, then forwards the last one with the reason `coalesced N writes of <key>`.
- **Exempts a force push.** A payload with `force: true` forwards alone, because a non-fast-forward can leave an intermediate commit pinned by an open pull request, so it is never coalesced across.
- **Refuses a force that is not a boolean** as `bad_event`. `force: "true"` is a force push by another name, and reading it as false would merge the one write the pipe promises never to merge.

Use it in front of a forge that counts calls and accepts repeated writes to one path. Three writes to `src/a.js` cost one call between them; a force push costs its own.
