# Architecture

The shape, from the outside in.

## The modules

| Module | Owns |
| --- | --- |
| `src/contract.mjs` | The vocabulary. Verdicts, actions, operation classes, the receipt |
| `src/refusals.mjs` | The registry. A refusal code that is not registered becomes a refusal |
| `src/levers.mjs` | The four pure levers. Budget, coalesce, squash, pace |
| `src/tiers.mjs` | Disclosure, and what a tier is allowed to reach |
| `src/renderings.mjs` | Five ways to land an effect, two of which dial |
| `src/trace.mjs` | Write ahead, replay, audit |
| `src/harness.mjs` | One pipe over a list of events |
| `src/registry.mjs` | Provisioned instances, isolation, revoke |
| `src/lint.mjs` | The SPEC v1 manifest gate |
| `src/verbs.mjs` | The one door the CLI projects |

## The order of operations

For each event the harness plans a trace entry, asks the pack to decide, then settles. The trace is therefore never behind the effect, which is what makes an audit meaningful rather than decorative.

Merges accumulate and flush at the end, one flush per key. Coalescing keeps the last write per key. Squashing folds the group into one operation that carries the ids it absorbed, so nothing is lost from the record even though the effect was combined.

## Why the levers are pure

A lever that reads a clock cannot be tested against a fixed list of events. Pacing returns events carrying an `at` field, so the schedule is data rather than a sleep. The caller decides whether to honor it, which is also how a test can honor it instantly.

## Why the transport is injected

A rendering that dials refuses while unarmed, and refuses again when armed but given no transport. Both refusals are registered codes. The result is that no test in this repository can reach the network by accident, and the wiring that does reach the network is one function the caller supplies.

## The refusal discipline

Every refusal is a registered code in `spec/refusals.json`. An unregistered code is itself a refusal, so a typo cannot become a logged finding. This is the same reason the decision vocabulary is closed: a policy engine that accepts any string is a policy engine that cannot be audited.
