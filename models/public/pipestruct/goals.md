# Goals

## Why this exists

Every consumer of a forge eventually gets banned, throttled, or rate limited into silence. The usual answer is a sleep in the caller, which is the wrong place for the decision. pipestruct moves the decision into the channel, so the caller states intent and the pipe decides the shape.

The concrete pressure that started this: a brain that writes to a forge is a burst of small writes to one tree, and a burst of small writes to one tree is exactly what a forge rate limit is built to stop.

## Short term

- Ship 0.1.0 as a runnable harness with four packs and a green gate.
- Make the five properties the gate, so a policy change that breaks conservation fails CI.
- Keep the runtime at zero dependencies, because a pipe that needs a package tree to decide whether to sleep is not a pipe.

## Medium term

- Wire the railyard connector, so the family's forge calls route through a provisioned instance.
- Give vant a brain write path that coalesces by tree and paces by key.
- Publish the receipt format, so a third party can audit a pipe without running it.

## Long term

- Make the pipe the default egress for the family, with one key per instance and one receipt chain per instance.
- Let an outside consumer adopt a pipe without adopting the family, because the contract is the product and the roster is not.

## What is deliberately not a goal

- Being a general proxy for arbitrary traffic. The product is forge-shaped pressure, and a general proxy would trade the one law for reach.
- Encryption. There are good tunnels; this is a router with a policy.
