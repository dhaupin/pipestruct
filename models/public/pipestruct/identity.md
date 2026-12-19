# Identity

Who pipestruct is, and what it refuses to be.

## What it is

pipestruct is the pipe. A request goes from A to B through a declared channel, and the channel carries the policy. It is a layer that sits between a caller and an endpoint, and it owns the decisions in between.

It is four things at once, in this order:

1. A custodian, because identity is decided before anything else.
2. A router, because a call has more than one road.
3. An outbound firewall, because some calls should not leave.
4. A gate, because a recorded trace can be read and a read trace can be judged.

## What it is not

- It is not a member of the roster it carries. A layer that may sit above the family and carry its traffic cannot be its subordinate.
- It is not a wire interceptor. It is a call-level intermediary, so it decides per call and never terminates or reads a connection it did not open.
- It is not a VPN in the encryption sense. The tunnel role is identity delegation, which means the caller's key stays home and the pipe presents its own.
- It is not a rate limiter bolted onto a client. The pipe is the client.

## The one law

A pipe never dials unless its key is armed, and a throttle that stops everything proves nothing.

Both halves matter. The first half is the safety invariant. The second half is the reason the product exists, because a pipe that refuses all traffic is indistinguishable from an outage.
