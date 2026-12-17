# connectors

The only layer that dials. A connector shapes a request and hands it to the
transport the frame injected. It never opens a socket itself, never reads a
credential off disk, and never keeps one between calls.

A connector may not read a file and may not schedule. Holding state across
events is a `services/` job, and a connector that tries to is refused.

Required layer. See [extension-layers](../../docs/reference/extension-layers.md).
