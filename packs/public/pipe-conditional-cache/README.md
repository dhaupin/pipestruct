# pipe-conditional-cache

A read that carries a validator becomes a conditional request on the next read, so a `304` costs nothing.

- **Applies to** `read` events.
- **Stores the etag** from `payload.etag` per key, after checking it is a string with no control characters.
- **Forwards the next read** with `conditional: true` and the stored `etag`, which the rendering sends as `If-None-Match`. A `304` reuses the cached body and does not spend the primary budget.
- **Forwards a read with no validator** as a plain read with the reason `no cached validator, plain read`.

The validator is checked at intake because it is echoed into a request header and replayed for every later read of the key. A value carrying CR or LF is `bad_event`, not a stored etag.
