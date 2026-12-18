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
| **a throttler, so fills do not get banned** | **not wired** | see below |
| the portable contract in `spec/` | **not started** | `spec/` holds `refusals.json` and nothing else |

161 tests, 0 fail. All gates green. `monoforge doctor` clean. That part is real.

## The one that matters

The reason this project exists is the throttler. Here is its state:

- `pace()` spaces events by an interval and is pure. Tested.
- `services/token-bucket` refills, is startable and revocable. Tested.
- `connectors/github-rest` builds a request shape. **Untested.**
- `http` and `forge` renderings refuse with `unimplemented_transport` unless the caller injects a transport. **No transport exists in this repository.**
- `grep -rn "fetch(" src/ connectors/ srv/ services/ adapters/` returns nothing.

So the frame has never made a request. The pace lever is not connected to a dial, the bucket is not connected to a connector, and the connector has no test that its output is a request anyone could send. Three separate pieces, each correct on its own, with no wire between them.

That is the gap between "an engine for extensions that need to do dangerous things safely" and an engine that has done one.

## What the description claims that the code does not

`package.json` and `docs/index.md` say: *the frame holds the credential, routes and paces the calls*.

- **holds the credential**: no. The connector takes a `token` argument from its caller, and the transport is injected. Nothing in the core stores, scopes or revokes a credential.
- **routes**: only to `/healthz`. A pipe is not reachable over HTTP.
- **paces the calls**: `pace()` exists and is not in the dial path.

The reference docs are honest about this (`pipe-contract.md`: "rather than opening a socket of its own"), so this is a one-sentence drift rather than a design lie. It still has to go, or be earned.

## Three things that block "done"

Ranked by what the product is for, not by what is easiest.

### 1. One dial, paced, through a bucket

Wire `pace` and `token-bucket` into the dial path, and give the repo a transport it can use in a test without reaching the network: a function that records the call. Then one test that proves the whole claim end to end, being three writes of one key to a forge, coalesced to one call, paced by a bucket of capacity one, with the second call refused rather than sent.

It turns three sentences true: the throttler exists, the connector is exercised, and the rendering is not a stub.

One decision comes before the code, and it is why this is not a one-liner. `settleForward` calls `rendering.send(event)` synchronously and `runPipe` is synchronous all the way up, so nothing in the frame can await a network call today. Either the transport stays a synchronous function the caller supplies (the frame paces and records, the caller blocks), or the harness becomes async (honest, and a breaking change to every test and to `runWorker`).

The first keeps the frame a pure decision engine and puts the blocking where the caller can see it. The second makes the frame a client. Both are defensible; they are not the same product, and picking one by accident is how a core gets an event loop in it.

### 2. `spec/SPEC.md` and `spec/trace.md`

A port cannot be written against code it has to read. The refusal codes are already in `spec/refusals.json`, which is the right instinct, and the rest of the contract is only in JavaScript: the pipe grammar, the operation classes, the four drop outcomes, the trace record, the three postures, the four tiers.

Until those are written down, "pypi and crates" is a wish, and a second implementation has no way to agree with the first. It is also the cheapest way to find out whether the core is genuinely separable, because a spec you cannot write from the code is a spec the code does not have.

### 3. Attribution in the receipt

The custody claim is that the frame knows who spent what. Today a receipt carries pipe, event, key, class, verdict, action, reason, outcome and time. It does not carry the consumer, the capability or the budget line.

`labs/TASKS.md` already says a forward without attribution is a LEAKED finding. That rule has no enforcement, and the field does not exist. It is a small change to `contract.mjs` and a large change to what the receipts can be used for.

## What I would cut

- **Slots A, B and C** (the CI runner) until there is one dial. A runner that cannot pace a call cannot solve the problem it was built for.
- **The relay inventory** and the family adapters. They are integration work for consumers that do not exist yet, and they will be rewritten once the transport is real.
- **pypi and crates** until `spec/SPEC.md` exists. Writing a port now would be writing a second dialect.

## Backlog shape

`labs/TASKS.md` has 61 done and 30 open, and the open ones span five repositories: pipestruct, railyard, vant, crashtest, govstruct. That is a portfolio backlog wearing a project's name, and it is why "almost done" is hard to answer from the file.

Suggested split: keep this file for pipestruct only, and move the railyard, vant, crashtest and govstruct items to their own files. Then "done" has a number attached to it.

## Drift found today

- `docs/index.md` carried a second version of the canonical sentence. Fixed in this commit.
- The connector, the only module that touches the shape of an outgoing request, has no behavioural test. Filed, not fixed.

## Open question

The name. `labs/TASKS.md` line 11 still has `npx govstruct names pipestruct --network` unticked, and `names.reserved` does not carry it. That is the one item on the list that can still change everything downstream, and it is a five-minute job.
