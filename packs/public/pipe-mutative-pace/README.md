# pipe-mutative-pace

Serial calls happen one at a time, spaced, and a forge's throttle header wins over the local interval.

- **Applies to** `serial` events.
- **Forwards** every call, with the reason naming the next slot. The default interval is 1000ms.
- **Obeys `retryAfter`** in the payload, in seconds. The wait is capped at one hour, so a hostile header cannot park a call for years; a clamped wait says so in the reason.
- **Never merges.** A comment, a review, a merge and a release must each happen, in order.

Use it in front of any API where order is the contract. The pipe paces; it does not sleep, retry or time out. Sending and waiting belong to the transport.
