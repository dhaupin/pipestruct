# Classifiers

One question, four answers, and a provider per service.

A classifier says what the **identity** of a write is, because everything the
gate does follows from that: `read` has no identity and is free to repeat,
`serial` has a fresh one every call, `coalescible` has one per key and the last
write wins, and `squashable` has one per key and the effects union.

The engine is `src/classify.mjs`. It is deliberately small and it is not shaped
around any one service. A provider here is data:

| file | service | the interesting part |
|---|---|---|
| `github-rest.mjs` | GitHub REST | no idempotency keys, so every identity is inferred from the route |
| `stripe.mjs` | Stripe REST | `POST` is both create and update, and a client can name its own write |

Adding a service means adding a file, not editing the engine. The engine
refuses a provider that could lose a write: the default for an unrecognised
write is serial and is not configurable, a rule that merges must name where its
identity comes from and how to build the key, and a stateful regex is refused.

The normative description is `docs/reference/classifiers.md`. The consumers are
`connectors/github-rest/gate.js` (plan and send) and anything else that needs to
know whether two writes are the same write.
