# adapters

Translation only. An adapter turns one shape into another and holds nothing.

An adapter may not dial, may not read a file, may not schedule. If it needs
any of those, the work belongs in `connectors/` or `services/`, and the
adapter should call into it instead of doing it.

Required layer. The gate refuses a tree without one, and refuses an adapter
that imports `node:net`, `node:fs`, `node:timers` or `node:child_process`.
See [extension-layers](../../docs/reference/extension-layers.md).
