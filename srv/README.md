# srv

The serving frame. This is the process that binds a port, routes a request to
a provisioned pipe, and writes the response. It owns the clock and the
process, which is why it is the one layer that may hold state and schedule.

A server may not spawn a process. No layer may.

Required layer. See [extension-layers](../../docs/reference/extension-layers.md).
