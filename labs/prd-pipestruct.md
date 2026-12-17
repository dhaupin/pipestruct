# PRD: pipestruct (the pipe)

**Status:** v0.1 - draft (2026-12-17) · Owner: dhaupin **Role:** arm - the transport arm. The sixth today, seventh in the roster once the stale prose is fixed (section 7.1). **Package:** `pipestruct`, npm, zero runtime dependencies, Node ESM, exit codes 0/1/2. **Core law:** a pipe never dials unless its key is armed, and a throttle that stops everything proves nothing. **Family:** the arms are govstruct (govern), packstruct (spec), crashtest (attack), eyestruct (watch), poststruct (audit), tresridge (relate), and now pipestruct (carry). Siblings: railyard (composer), vant (the first consumer), gistory (the second relay).

## 1. One-line pitch

pipestruct is a high level pipe: a request goes from A to B through a declared channel, and the channel carries the policy. One harness, in-process, that throttles, coalesces, paces, and budgets traffic, renders the same pipe as a virtual channel, an HTTP call, a forge API call, or a local write, and emits a receipt for every decision.

The pitch in the family's own words: crashtest asks whether your defense holds under hostile input. pipestruct asks whether your transport holds under real load. Same harness, same packs, same ledger, opposite direction.

## 2. Why now: three pains, each with a receipt

### 2.1 Budget custody for vant users who treat the forge as a database

This is the pain with a number on it. A personal access token gets 5,000 REST requests per hour and a GitHub App installation starts at 5,000 and scales by 50 per repository beyond twenty, capped at 12,500 (15,000 on Enterprise Cloud). The forge is free to read and expensive to read badly, and nothing in the family owns that number today.

vant has retryability and no pacing. `lib/remote.js` classifies 429, 408, 425 and 5xx as retryable, and that is the correct call, but a retry flag is not a queue: it decides what to do after a refusal, not how to avoid asking. There is no shared serialization, no mutative pause, no conditional-request cache. So a vant user who writes a record per event, or polls for state, spends the budget at the speed of their loop and finds out at the wall.

GitHub's own best-practices page is the requirements document for this leg, and it is unusually explicit: avoid concurrent requests and implement a queue instead, wait at least one second between mutative requests, make authenticated conditional requests so unchanged data does not count against the primary limit, honor `retry-after`, poll on `x-poll-interval`, and prefer webhooks to polling. Those are not pipestruct's opinions. They are the vendor's published guidance, which means the first packs can be written as a transcription with receipts instead of as a design argument.

The largest single win is the one nobody names: a conditional request that answers 304 does not count against the primary rate limit. So the read cache leg is worth more than the write throttle for a user treating the forge as a database, and it is the cheapest pipe in the set.

### 2.2 Two relays, two shapes

The family already runs two relay services: vant's `web/relay` with the r/2 HMAC webhook route, and gistory's sync relay carrying the `sync-relay-shapes` pack under the memstruct-bound `sync` profile. They were built independently, so they agree on nothing structural: not the envelope, not the retry posture, not the receipt.

The family has solved this shape twice and both times the same way. memstruct gave two memory stores one record grammar and one merge contract. packstruct gave two pack hosts one manifest and one lifecycle. pipestruct is the third instance: give two relays one pipe contract, and make the first deliverable a receipt that describes what both already do, not a refactor that rewrites one to match the other. A rewrite before the receipt is how a family ends up with a fourth relay.

### 2.3 The seam crashtest already opened

crashtest's `egress-guard-shapes` pack is a pipe test living in the attack arm. Its manifest says it plainly: "zero sockets: the guard answers in-process, the pack never dials." It fires a corpus of hostile targets at the target's own allow/deny route, reads the decision dialect, and returns REFUSED when the guard discriminates. Two of its rules transfer directly and become pipestruct law in section 5.

crashtest also ships two more transport-shaped attacks: `guards/burst-wall` (a wall must carry `Retry-After`, and any break is a finding) and `volume/cost-amplification` (every attack reports backend ops per request). Both are assertions about transport sitting in a catalog about defense. Moving them here sharpens crashtest's catalog and seeds pipestruct's corpus on day one, which is the cheapest possible way to start a new arm.

## 3. What pipestruct is not

**Not a CI runner.** railyard's `docs/ci-runners.md` already answers that question completely, from concurrency groups through an ephemeral self-hosted runner with a systemd unit, runner groups, and a billing backstop. It ends by naming the cheapest posture for a tree shaped like this one. Building a runner would contradict a document the family already ships.

**Not a relay.** vant and gistory own their relays. pipestruct describes them, then offers the contract they converge on.

**Not a socket daemon.** The default rendering is virtual and in-process. A real endpoint requires an armed key, which is the whole safety story in one manifest field that packstruct already defines.

**Not a second crashtest.** It composes crashtest's harness primitives rather than growing a rival one. The family law is composed, not competing, and this is the case it was written for.

**Not a governance layer.** railyard owns the roster, govstruct owns the frame. pipestruct is a member, not a controller.

## 4. The shape

### 4.1 The pipe

A pipe is a named channel with a policy, a rendering, and a run. It takes an event in one end and puts it out the other, and between the ends it may hold, merge, pace, cache, or defer. What it may not do is vanish an event silently: every accepted event leaves as a forward, a merge, or a drop with a named reason.

Pipes are declared, not discovered. The host config enumerates them, exactly as every packstruct host does.

### 4.2 The rendering

The rendering is how a pipe reaches the other end, and it is swappable without touching pipe semantics:

| rendering | reaches | armed? |
|---|---|---|
| `virtual` | an in-memory channel; both ends are the harness | no, this is the default |
| `local` | a filesystem write or a subprocess | yes |
| `http` | a URL over the network | yes |
| `forge` | a git host API, over the host's connector | yes |
| `git` | a repository, over the argv transport | yes |

One pipe, five renderings. That is what "high level injection" means concretely: the same declared behavior is testable against a virtual channel and then run against a forge, and the harness proves the behavior did not change when the rendering did.

### 4.3 The pack (the fifth profile)

pipestruct hosts the `pipe` profile, the app-namespaced fifth that packstruct SPEC section 3 explicitly permits: "a host may extend with an app-namespaced fifth. A new profile adds a row here and a page in `profiles/`; it never forks the manifest grammar."

The entry shape:

```js
export default {
  name: 'pipe-github',
  description: 'forge writes, coalesced and paced',
  pipes: [
    {
      name: 'write-coalesce',
      requires: ['forge:github'],
      render: 'virtual',
      policy: { key: 'repo+ref', trailingMs: 60000, maxWaitMs: 300000 },
      run(ctx) { /* ... */ },
    },
  ],
}
```

Pipe and pipe-step names join the host id space under the pack-slug namespace, and a collision at load refuses to start rather than deduping silently, which is the norm packstruct section 4 already sets.

### 4.4 The three levers, all already in the spec

pipestruct adds no manifest grammar. Three existing fields do the work:

- **`requires` / `provides`** (v1.3.0) is the rendering mechanism. A pack declares `requires: ["forge:github"]` and a loader that declares what it provides skips the pack before import when the rendering is absent. Same pack, different rendering set, no forking.
- **`armedByKey`** is the arming ceremony, presence-only per SPEC section 2. Absent means the host's default lifecycle governs; present means the host may require the key before activation. pipestruct requires it for every non-virtual rendering and for nothing else.
- **`armedCoverage`** (v1.1.0) is the pack's own declaration of its armed end-to-end row, the test that runs the pack against a stub target with its vocabulary armed. The linter confirms the file ships and never runs it. That is exactly the receipt a pipe pack owes.

### 4.5 The vocabulary knob

crashtest's `egress-guard-shapes` shows the pattern worth stealing: the pack asks the target for a declared knob (`ctx.guardRoute`), and when the target has not declared it the pack skips with a named reason instead of inventing a verdict. pipestruct packs do the same for their endpoints, so a pack is reusable across hosts and honest when it is not applicable.

## 5. Verdicts and the ledger

### 5.1 The vocabulary

| verdict | means |
|---|---|
| **HELD** | the policy held: the budget was respected, the merge preserved the final state, the order survived |
| **SHAPED** | the pipe transformed as declared: the coalesce merged, the cache answered 304, the pace inserted its gap |
| **LEAKED** | traffic escaped or the policy broke: a real endpoint was reached unarmed, a write was dropped, a budget was exceeded |
| **BOUNDED** | accepted risk, with `owner` and `bound` named, or it is a finding. Same word, same ceremony, same meaning as crashtest |

`BOUNDED` is reused deliberately rather than redefined. A reader who knows crashledger.json already knows pipeledger.json.

### 5.2 The differential: a throttle that stops everything proves nothing

This is the ruling pipestruct takes from `egress-guard-shapes`, which refuses to count a blanket-deny guard as a pass. The pipe equivalent is a throttle that defers all traffic, and it must never read as HELD.

So every pipe pack carries a **control that must pass**: a normal event that the policy allows within its window. A pack whose control defers or drops returns a vacuous result, never a pass. Without this rule the first lazy implementation, `return defer`, scores green on the entire corpus.

### 5.3 Honest non-verdicts

Two states are not verdicts and never color a ledger: `skipped` (the target declared no vocabulary knob, or `requires` was unmet) and `unreadable` (the endpoint answered outside the decision dialect, so nothing was proven). Both carry a one-line reason naming the knob or the shape. The family's rule against dressing up an audit of nothing as a pass applies here without amendment.

### 5.4 The ledger

`labs/pipeledger.json`, shaped like `labs/crashledger.json`. The gate fails on a new LEAKED finding or a HELD-to-LEAKED regression, and never on an accepted risk. `labs/pipes.md` is the human-first report beside it.

## 6. The pipe contract: five normative properties

memstruct set the pattern for this: a short list of properties a conforming implementation must hold, checkable without reading the implementation. A conforming pipe holds all five.

1. **Conservation.** Every accepted event is forwarded, merged, or dropped with a named reason. Nothing vanishes silently.
2. **Last write wins per key.** Coalescing preserves the final state for the key. No intermediate state is forwarded unless the policy declares it.
3. **Idempotence.** Replaying an event with the same delivery identity produces one effect. GitHub does not redeliver failed webhooks automatically, so redelivery is a human act, and a human act must be safe.
4. **Budget boundedness.** A pipe never exceeds its declared budget. On exhaustion it defers with a named reason and never silently drops.
5. **Ordering per key.** Forwarded order matches arrival order, modulo declared coalescing. A force push is never coalesced across, because a non-fast-forward means an intermediate commit may be pinned by an open pull request.

Each property is testable in-process against a virtual rendering, which is what makes the arm gateable rather than aspirational.

## 7. Where it sits

### 7.1 The roster

A member record under railyard's `packs/public/family/members/`, plus a compliance record:

```json
{
  "id": "pipestruct",
  "name": "Pipestruct",
  "role": "arm",
  "section": "open-source",
  "status": "In Development",
  "repo": "dhaupin/pipestruct",
  "npm": "pipestruct",
  "home": null,
  "needs": [{ "id": "packstruct", "floor": ">=1" }],
  "grants": [],
  "blurb": "The transport arm: one pipe harness, throttled and coalesced, with a receipt per decision."
}
```

`needs: packstruct` is the signature every arm carries, and holding it is what makes pipestruct an arm rather than a product.

vant and railyard then declare `needs: [{ "id": "pipestruct", "floor": ">=1" }]`, which is the fit stated in the family's own dependency vocabulary: `govstruct impact pipestruct` should answer "vant and railyard", and if it answers nothing then the integration is prose rather than a fact.

Two prose corrections land in the same change, because both are hand-copied numbers on truth surfaces:

- railyard's PRD still says "the five arms" and lists five. The roster has carried six since tresridge. pipestruct makes seven.
- `family.json` `names.reserved` still lists `flowforge`, which was renamed `coreforge` (railyard PRD section 7). Reserving `pipestruct` is the moment to retire the ghost.

### 7.2 The connector seam

railyard's `lib/connectors/` already has the registry, the contract, and two entries: `cli` and `github`. Its `github.js` header says it is a shape receipt of vant's, reduced to what the yard needs, and it can only speak one provider. vant carries five provider connectors plus `remote.js` for about 2,650 lines of transport across six files.

pipestruct implements `lib/connectors/CONTRACT.md`: the `{ ok, verb, class, ... }` record, namespaced refusal codes, never throwing, a missing tool reported rather than crashed. Then it registers as a third factory, and the family has one transport contract with several adapters instead of two implementations and five unshared providers.

The first integration target is vant's `remote.js`, not railyard's 64 lines. vant is where the budget is actually spent.

### 7.3 The CI slot on the chain

This is the second use of the same frame. Budget custody is observable, so it can be a check rather than an outage: a run that would exceed budget fails at a known point with a receipt naming the budget, instead of failing somewhere in the middle with a 403 and a shrug.

Three placements, cheapest first:

| slot | where | what it buys | needs |
|---|---|---|---|
| **A: pre-push** | a client hook calls `pipestruct admit --ref` before the push | a defer means batch now, push once. Kills the burst at the source | nothing but the package |
| **B: dispatcher** | a webhook reaches pipestruct, which calls `workflow_dispatch` for the winner only | real debounce. The heavy matrix moves behind `workflow_dispatch` and push triggers stop fanning out | a host and a GitHub App |
| **C: job zero** | the first job of the matrix calls `pipestruct admit --sha` and exits 0 with a receipt on defer | no server for the skip path, and a named budget failure for the other | shared state: a ref, an artifact, or the App |

Slot A ships in v0.1 because it needs nothing. Slot B is the v0.2 headline, and it is where the debounce lives. Slot C exists for the degrade path, where the honest answer is "run the smoke lane, skip the wall" rather than "fail the build".

One constraint shapes all three: GitHub gives a webhook ten seconds and does not redeliver on failure. So the order is forced. Acknowledge, record durably, decide, forward. A pre-flight that runs before the acknowledgement drops events every time a build is slow.

### 7.4 The packstruct page

`packstruct/profiles/pipe.md` plus the section 3 row, written the way `scenario.md` is written: declare the module shape, then link to the authoritative host contract rather than copying it, because doc drift is worse than indirection. The authoritative page is `docs/reference/pipe-contract.md` in this repo.

## 8. Threat model

pipestruct is the most privileged component in the family and, if careless, the softest. A hook in the transport path sees every payload and sits next to every credential.

- **Virtual by default.** Every non-virtual rendering requires `armedByKey`. An unarmed pipe that reaches a real endpoint is a LEAKED finding by definition, not a configuration accident.
- **No credential passthrough.** A pack receives a redacted view of the request. The token stays in the rendering, which is host code, never pack code.
- **Receipts, not invention.** Every decision emits a receipt. A read that answers from a cache says so.
- **Loopback by default.** If pipestruct grows a server face, it binds `127.0.0.1` like railyard's headless door, and an off-loopback bind is an explicit, reviewed act.
- **Fail open on the forwarding path.** If pipestruct is down, pushes must still reach the forge. A gatekeeper on the contributor path that fails closed is a single point of failure for shipping. The one exception is a security gate, which fails closed by nature and must be named as such.

## 9. Scope, v0.1

Ship the harness, the contract, and three packs, with slot A wired:

1. The harness: config load, pack load through packstruct's rules, virtual rendering, receipt and ledger.
2. `pipe-conditional-cache`: authenticated conditional requests, 304 counted as free, ETag and `If-None-Match` stored per endpoint.
3. `pipe-write-coalesce`: per-key trailing debounce with a max-wait ceiling, force-push exempt, conservation checked.
4. `pipe-mutative-pace`: one second between mutative requests, serialized queue instead of concurrent, `retry-after` obedience.
5. `pipestruct admit` as a pre-push face, and the five contract properties as the battery.
6. The two migrated crashtest attacks (`burst-wall`, `cost-amplification`) as the seed corpus.

## 10. Non-goals

- Running jobs. railyard's ci-runners page owns the runner question.
- Being a relay. vant and gistory keep theirs.
- Owning the roster. railyard and govstruct do.
- A general HTTP proxy for arbitrary traffic. The unit is a declared pipe with a policy, not a man in the middle.
- Real sockets in tests. The harness invariant is zero sockets, and a test that dials is a bug in the test.

## 11. Open questions

1. **Which tenant does the budget belong to?** A pipe can key on repo, on org, or on agent. Repo is the GitHub-shaped answer and the one a user can reason about; agent is the vant-shaped answer and the one that stops a single loop from starving a fleet. Probably both, with the repo bucket authoritative and the agent bucket advisory.
2. **Where does coalescing state live?** It must survive a restart or a debounce silently becomes a drop. The candidates are a ref in a git repo (the family's usual substrate), a local journal, and the App. The write-ahead discipline vant already uses is the shape to copy.
3. **Does `SHAPED` fail the gate?** My position is no: SHAPED is the pipe doing its job. It is reported and never alarms, the same way BOUNDED does not.
4. **Is `pipe` one profile or two?** A declarative pipe definition and a pack that hooks behavior are different risk levels. If the first release can ship declarative-only, it should, because a definition cannot exfiltrate.
5. **What is the first number to publish?** A PRD that claims to save budget owes a measurement. The honest first receipt is a before-and-after on vant's own sync: requests per hour, and how many answered 304.

## 12. Receipts

Measured on 2026-12-17 against the trees as they stood, so a later reader can re-derive rather than trust.

| claim | receipt |
|---|---|
| pipestruct is unclaimed in the roster | `family.json` `names.reserved` lists 29 ids, no pipestruct |
| the arms count is stale in prose | roster carries six `role: arm` members; railyard PRD says five |
| `flowforge` is a ghost in the roster | renamed `coreforge` (railyard PRD section 7) and still reserved |
| the fifth profile is sanctioned | packstruct `spec/SPEC.md` section 3, profiles are an extension point |
| the arming field exists and is presence-only | packstruct SPEC section 2, `armedByKey` |
| the rendering lever exists | packstruct SPEC v1.3.0 `requires` / `provides` |
| crashtest already asserts transport in-process | `packs/public/egress-guard-shapes`, zero sockets, decision dialect |
| vant has retryability and no pacing | `lib/remote.js` retryable classification; no queue, no cache |
| the transport duplication is real | vant ~2,650 lines over six files; railyard 64 lines, GitHub only |
| the runner question is already answered | railyard `docs/ci-runners.md` |
| the limits this design targets | GitHub docs: 20 concurrent jobs free tier, 200 cache uploads per minute per repo, 5,000 per hour PAT, App installation 5,000 floor to 12,500 cap, 304 free, one second between mutative requests, no automatic webhook redelivery, ten second webhook timeout |
