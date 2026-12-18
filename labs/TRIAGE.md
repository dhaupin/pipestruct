# Triage, 2026-12-17

Where the frame is against what it is for. Evidence is a command or a file, not a memory of a good evening.

## Scoreboard

| requirement | state | evidence |
|---|---|---|
| extension surface is the attack surface | **done** | `pipestruct core`, `lint:layers`, `test/provenance.test.mjs` |
| nine stages, lifecycle x phase | **done** | `src/stages.mjs`, `test/stages.test.mjs` |
| docs decoupled from the family | **done** | no family names in `README`, `docs/index`, `what-it-is`, `extension-layers` |
| one canonical sentence | **drifted, now fixed** | `docs/index.md` said "privileged operations"; everything else said "dangerous things safely" |
| packs are the on-ramp | **done** | `runPackHooks`, `docs/reference/writing-a-pack.md`, six public packs |
| mashes, strictest wins, order-independent | **done** | `src/mash.mjs`, `test/mash.test.mjs` (8 tests) |
| core imports no layer | **done** | `lintCore`, tested for non-vacuity |
| sandboxed, registry-gated, role-based init | **done for packs** | `src/worker.mjs`, `test/worker.test.mjs` (8 tests) |
| release on npm | **done** | `npm pack --dry-run` ships `src`, `spec`, six packs |
| release on pypi and crates | **not started** | a bullet in `labs/TASKS.md` P15 |
| a CI runner | **not started** | slots A, B, C in `labs/TASKS.md` |
| a gateway and a proxy | **partial** | `srv/http` binds, serves `/healthz`, sets a header baseline; it does not route a request to a pipe |
| **a throttler, so fills do not get banned** | **done** | `pace` in the dial path, `test/pace.test.mjs`, `examples/github-forge` |
| the portable contract in `spec/` | **done** | `spec/SPEC.md`, `spec/trace.md`, `spec/conformance/cases/` |

182 tests, 0 fail. All gates green. `monoforge doctor` clean. That part is real.

## The one that mattered, and no longer does

The throttler was the reason the project exists and the one thing that was not wired. It is wired now, and the shape it took is worth recording because it settles the question the triage raised.

`settleForward` asks the pace lever before it spends the budget, so a call that never happens costs nothing. An empty bucket defers with the reason `paced, no token` and a `BOUNDED` verdict. The frame still never sleeps and never retries: a sleeping frame is a blocked process with no receipt, and a retrying frame is a hidden policy. Retry, timeout and circuit breaking stay with the transport, which is the caller's code.

That answers the synchronous transport question by refusing to have it. The transport stays synchronous because the frame never dials. `examples/github-forge` queues the requests the frame decided to send, and `flush` is the only function that touches a socket. A run is therefore reproducible from its own outbox, and a test cannot reach the network by accident.

The connector, which shapes every outgoing request and had no behavioural test, now has eight, including the conditional-header path that makes a 304 free.

## Three things that block "done" now

### 1. A second implementation, to prove the spec

`spec/SPEC.md` and the conformance cases exist, and the cases run against this engine. They have not been run against anything else, so "the same contract" is still a claim about one implementation. The cheapest proof is a port that passes the same cases in another language, and the cheapest port is the subset the cases cover: load a pack, decide, settle in order, write a receipt.

### 2. A durable traveler

Attribution names the consumer, and the consumer is the traveler's id in this process. A traveler is built in memory by whoever starts the process, so a receipt cannot name a tenant across a restart. That is the open question the task list asks twice, and attribution now depends on the answer.

### 3. The `pipe` profile in packstruct

This repository is the authoritative contract for the `pipe` profile, and packstruct SPEC section 3 still lists four profiles without it. Until the row and `profiles/pipe.md` exist, a packstruct user cannot tell that this host exists. It is a small change in another repository, and it is the one that makes the whole thing legible from outside.

## What I would cut

- **Slots A, B and C** (the CI runner) until there is a second implementation. A runner that only works on one runtime is a feature of that runtime.
- **The relay inventory** and the family adapters. They are integration work for consumers that do not exist yet, and they will be rewritten once the transport is real.
- **A broad pypi or crates port.** Write the narrow one the conformance cases describe, and let the cases grow with it.

## Backlog shape

`labs/TASKS.md` has 61 done and 30 open, and the open ones span five repositories: pipestruct, railyard, vant, crashtest, govstruct. That is a portfolio backlog wearing a project's name, and it is why "almost done" is hard to answer from the file.

Suggested split: keep this file for pipestruct only, and move the railyard, vant, crashtest and govstruct items to their own files. Then "done" has a number attached to it.

## Drift found, and what found it

- `docs/index.md` carried a second version of the canonical sentence. Fixed.
- A replay wrote `live` into its own trace record. Found by writing `spec/trace.md`, fixed.
- A decider returning a raw object bypassed the vocabulary, so `unknown_verdict` was never thrown in process. Found by the first run of the conformance cases, fixed at the boundary every decider crosses.
- A pack's entry could answer to a name the registry never granted. Found by writing the spec, fixed in the loader.
- Docs wrote `pipestruct_tier_widened` where the engine throws `tier_widened`. Not drift: the wire code is the prefix and the key, and the spec now says so. `scripts/check-refusals.cjs` keeps the two honest.

## Open question

The name. `labs/TASKS.md` line 11 still has `npx govstruct names pipestruct --network` unticked, and `names.reserved` does not carry it. That is the one item on the list that can still change everything downstream, and it is a five-minute job.
