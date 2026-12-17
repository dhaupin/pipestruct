# services

Things that run inside the frame and stay alive between forwards: refilling
buckets, half-open breakers, debounce timers, metric aggregates.

This layer exists because the four levers are pure. A lever has no clock and
no memory, so anything that needs either has to live somewhere, and that
somewhere is here rather than inside a pack.

A service may hold state and schedule. It may not dial: an outbound call
still goes through a connector. Every service declares a `tier` and exports
`start` and `stop`, because a service with a timer and no stop outlives the
pipe that started it, and that leak is the exact failure this layer exists
to prevent.

See [extension-layers](../../docs/reference/extension-layers.md).
