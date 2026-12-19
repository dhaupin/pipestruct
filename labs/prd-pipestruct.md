# PRD: pipestruct (the pipe)

**Status:** v0.4 - draft (2026-12-17) · Owner: dhaupin **Role:** standalone, deliberately outside the roster for now. It may sit above the family, so it cannot be a subordinate of it (section 7.1). **Package:** `pipestruct`, npm, zero runtime dependencies, Node ESM, exit codes 0/1/2. **Core law:** a pipe never dials unless its key is armed, a throttle that stops everything proves nothing, and flexibility lives in the pack while invariants live in the host. **Family:** the arms are govstruct (govern), packstruct (spec), crashtest (attack), eyestruct (watch), poststruct (audit), tresridge (relate). pipestruct hosts their pack convention without joining their roster, and its first consumers are vant and railyard.

## 1. One-line pitch

pipestruct is a high level pipe: a request goes from A to B through a declared channel, and the channel carries the policy. One harness, in-process, that throttles, coalesces, paces, and budgets traffic, renders the same pipe as a virtual channel, an HTTP call, a forge API call, or a local write, and emits a receipt for every decision.

The product shape is a **VPS of pipes**. A consumer provisions pipe instances that do not otherwise exist for them: a rate-limit-aware write channel, a coalescing event channel, a conditional cache in front of a forge. Each instance is allocated, isolated, armed, audited, and revocable, with its own budget, its own queue, its own state, and its own receipt chain. Nobody can buy that from a forge. pipestruct manufactures it and rents it one pipe at a time.

The second half of the product is the **frame and the spec**, because a pipe a consumer depends on has to be a promise rather than a behavior. That means a versioned surface contract, a frozen grammar, and a deprecation window, in the same spirit as packstruct's frozen v1 manifest and railyard's `contract: 1` marker.

The pitch in crashtest's terms: crashtest asks whether your defense holds under hostile input. pipestruct asks whether your transport holds under real load. Same harness, same packs, same ledger, opposite direction.

### 1.1 The position, in order

Three functions and one position. The order matters, because each one is only enforceable given the one before it.

| | what it is | why it has to come in this order |
|---|---|---|
| **custodian** | holds the credential, counts the spend, refuses on the consumer's behalf | you cannot throttle a token you do not hold |
| **router** | picks the adapter, the provider, the rendering, the fallback | you cannot route traffic you do not carry |
| **firewall** | outbound policy: what may leave, to where, how fast | you cannot refuse traffic you do not route |
| **gate** | turns a trace into a verdict at a point in a chain | you cannot gate on evidence you did not record |

Router, firewall and the CI and QC opportunity are what the project keeps naming, and all three are real. Custody is the position underneath them, and it is the one that makes the other three enforceable rather than advisory. Section 4.6 says it plainly: the proxy cannot be bypass-proof, so the credential is the enforcement. That is why custody is first in the table even though it is last in the pitch.

One line for the record and the README: a multi-functional tunnel that holds the family's forge credentials, routes and paces the calls, and leaves a replayable trace for every decision.

Two things sit outside that ladder and must not drop out of the story, because they are the parts a competitor cannot copy quickly. The **frame** (a frozen grammar, four markers, a receipt chain that rebuilds attribution) is what lets a stranger depend on the thing at all. And the **trace** is what turns transport into a QC product, because it can answer what an agent did to a repository after the fact, which is a question nothing else in the family can currently answer about transport.

The CI and the QC halves are worth keeping separate in the pitch even though they share one artifact, because they sell to different buyers. CI sells to whoever pays the Actions bill: it is about minutes, queue pressure, and not getting the account throttled. QC sells to whoever has to trust an agent: it is about proof, replay, and the audit that survives the session. One artifact, two buyers, and the second one is the harder sell with the better margin.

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

crashtest also ships two more transport-shaped attacks: `guards/burst-wall` (a wall must carry `Retry-After`, and any break is a finding) and `volume/cost-amplification` (every attack reports backend ops per request). Both are assertions about transport sitting in a catalog about defense. Moving them here sharpens crashtest's catalog and seeds pipestruct's corpus on day one, which is the cheapest possible way to start.

## 3. What pipestruct is not

**Not a CI runner.** railyard's `docs/ci-runners.md` already answers that question completely, from concurrency groups through an ephemeral self-hosted runner with a systemd unit, runner groups, and a billing backstop. It ends by naming the cheapest posture for a tree shaped like this one. Building a runner would contradict a document the family already ships.

**Not a relay.** vant and gistory own their relays. pipestruct describes them, then offers the contract they converge on.

**Not a socket daemon.** The default rendering is virtual and in-process. A real endpoint requires an armed key, which is the whole safety story in one manifest field that packstruct already defines.

**Not a second crashtest.** It holds crashtest's posture without importing crashtest: zero sockets, a decision dialect, a ledger, and a differential control that refuses to count a blanket pass. The posture is a published contract, so it can be implemented against the contract rather than vendored, which keeps the dependency direction clean. Where crashtest's code is genuinely reused it is a dev dependency for the seed corpus, never a runtime one.

**Not a governance layer.** railyard owns the roster, govstruct owns the frame. pipestruct is not a controller.

**Not a family member, yet.** It stays outside the roster until the question in section 7.1 is settled. It depends on the family's *specs* and never on the family's *packages*, and that distinction is the whole reason the layer can sit above: a spec is a text file, a package is a dependency, and only the second one inverts.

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

### 4.6 The layer model

Four network roles, each real here, and none of them a socket.

| role | what it is in pipestruct | what it is not |
|---|---|---|
| proxy | a call-level intermediary: the caller asks a pipe, the pipe decides, the pipe forwards | a wire interceptor. It cannot catch code that calls the forge directly |
| tunnel | identity delegation: the consumer holds a capability, pipestruct holds the credential | encryption. TLS is the forge's job and pipestruct adds nothing to it |
| routing | path selection: which rendering, which provider, which upstream, which fallback | a load balancer. There is no pool of equivalent upstreams, there is one budget |
| firewall | outbound policy at the pipe boundary: what may leave, to where, how fast | a WAF. It protects the family's clients from overspending, not its servers from attackers |

Two of those need correcting, because the network metaphor imports assumptions that do not hold.

The proxy is not a socket proxy, so it can never be bypass-proof. A library that calls the forge directly is invisible to pipestruct and no amount of policy changes that. The honest consequence is that adoption is a choice, and the enforcement is "the credential lives here" rather than "the traffic must pass here". That is the tunnel's job, and it is why the tunnel is the load-bearing role.

The tunnel is identity delegation, and it is the strongest part of the model. You cannot throttle someone else's token, you can only throttle your own. So pipestruct holds the credential, a GitHub App installation rather than a personal token, and the consumer holds a capability that names what it may do. That is what makes budget custody real instead of advisory, and it is the reason the threat model calls this a custodian.

It also has a cost that has to be designed rather than discovered. Centralizing identity destroys per-consumer attribution at the forge: the forge's audit log will say pipestruct did everything. So the receipt chain has to reconstruct what the forge lost, with every forward recording which consumer, which capability, and which budget line it drew on. Without that, the tunnel makes the family less auditable than it was before.

### 4.7 The flexibility rule

The goal is a layer flexible enough to do all sorts of things. That is the right goal for a product and the wrong goal for a safety layer, because a layer with no invariant is a man in the middle. The resolution is a division rather than a compromise.

**Flexibility lives in the pack. Invariants live in the host.**

A pack may do anything the host's capabilities allow. The host may not. The five properties hold for every pipe, the arming ceremony gates every real rendering, a drop carries a name, and an accepted risk carries an owner. None of those are configuration. A pack that needs one relaxed is a host change under review, which is the only place a safety decision should be able to happen.

### 4.8 Two taxonomies the flexibility needs

Squashing a bunch of vant requests and slowly dropping requests are both real, and both are only safe with a classification, because not every request may be squashed and not every drop is legal.

**What may be squashed.** The class belongs to the operation, not to the pipe.

| class | rule | example |
|---|---|---|
| squashable | N operations become one, with identical effect | N file writes into one commit, N blob updates into one PUT |
| coalescible | only the last survives, earlier ones are superseded | a ref update, a status field |
| serial | every one must happen, in order, so pace only | a comment, a review, a release |

The line is meaning, not volume. Two comments cannot become one without lying, so a pipe that squashes them is broken however good its budget arithmetic is. A pipe that squashes a tree of file writes into one commit is correct, and it is the single biggest win available against a vant brain, because a brain is a directory of markdown and a sync is usually many writes of one tree.

**How a drop is allowed to happen.** Conservation says nothing vanishes silently, so a drop is always one of four named outcomes, and the operation class decides which are legal.

| outcome | what the caller sees | legal for |
|---|---|---|
| hard drop | an error with a code | reads only, and only when nothing stale is available |
| soft drop | a defer, with a receipt and a retry hint | reads and serial writes |
| slow drop | queued, then expired with a named reason and the event's age | serial writes under sustained pressure |
| degrade | a cheaper version forwarded, with the substitution recorded | reads, as a stale answer, and writes where a partial is meaningful |

Slow dropping is the good answer to the ban problem, because it spreads a burst over time instead of refusing it, and refusing a burst is precisely what a secondary rate limit punishes. It also has a hard ceiling. A deferral that never expires is a black hole, and a queue with no age is a memory leak with good manners. So every slow drop carries a maximum age, and an event that ages out is a LEAKED finding rather than a quiet deletion.

One rule cuts across all four: **a mutation is never dropped, only merged, deferred, or refused by name.** Silently losing a write is the one failure a transport must not have, because the caller has no way to find out it happened.

### 4.9 The adapters: fam, connector, srv

Completely flexible means the rendering is an adapter rather than a code path. Three kinds, and the third is what keeps the invariant while the first two make it useful.

| adapter kind | speaks | dials | example |
|---|---|---|---|
| fam | a sibling's contract, in-process | no | a govstruct render, a railyard verb table |
| connector | a host's connector contract, over a CLI or an API client | only if the connector does | vant's `lib/remote.js` provider, railyard's `cli` and `github` |
| srv | an out-of-process worker over NDJSON stdio | no, stdio is not a socket | crashtest's `wordpress: { wpRoot }` spike, vant's `*-srv` connectors |

The srv adapter is the one that matters, because it is how the layer stays flexible without opening a socket. A Python, Rust, Julia or PHP transport can be a worker that reads JSON lines on stdin and writes them on stdout, which is the pattern crashtest already uses for its WordPress spike and vant already uses for its sidecar connectors. So the zero-socket invariant was never a limit on languages or processes. It is a limit on dialing.

The fam adapter is the mirror of section 7.1. It speaks a sibling's contract without importing the sibling's package, because a contract is text and an adapter to text is not a dependency. That is what lets pipestruct route to govstruct or railyard while still sitting above them.

### 4.10 Delegated transparency

A consumer delegates the credential and gets transparency back. The family already runs this axis twice: the mounts registry has three tiers, `public` ships upstream, `private` is ecosystem internal, `local` never pushes; and the branch slate has a permanent integration branch, a promotion branch, and a free-bird dev branch. pipestruct uses the same axis for disclosure, and the tier is a property of the pipe instance rather than of the host.

| tier | the definition | the trace | the receipts | upstream |
|---|---|---|---|---|
| `public` | publishable | publishable | publishable | yes |
| `private` | ecosystem only | ecosystem only | the consumer's | yes |
| `local` | never leaves the machine | local only | local only | no |
| `staging` | publishable | publishable | publishable | no, virtual rendering only |

`staging` earns its place because it is the tier where the transparency promise and the safety invariant are the same fact. A `staging` pipe runs against the virtual rendering and cannot dial, so its receipts are safe to publish by construction. That makes it the right default for a consumer who wants to prove behavior before trusting a credential to it, and it is the tier a CI gate should run in.

Two rules keep the tiers honest. A tier is never widened silently: `local` to `private` to `public` is a reviewed act with a receipt, the same way a mount moves between tiers. And a tier is a claim about disclosure, never a claim about safety, because `public` does not mean correct and `local` does not mean safe. The five properties are what mean safe, and they hold in every tier.

### 4.11 The trace, simulation, and audit

This is the part that extends crashtest rather than imitating it, and it is one artifact: **the trace**.

A trace is the ordered record of a pipe's life, being the events in, the decisions, the renderings used, the outcomes, and the reasons. It is the same object in three postures.

| posture | input | what it proves | dials |
|---|---|---|---|
| live | real events, a real rendering | the policy held under real load | yes, if armed |
| simulate | a trace, replayed against the virtual rendering | the same policy produces the same decisions, deterministically | no |
| audit | a trace, read offline against the five properties | what actually happened, and whether it was legal | no |

Simulation is the crashtest posture applied to transport, and its harness already does the hard part: a deterministic seed, an in-process target, a decision dialect, and a ledger that fails only on new findings or regressions. pipestruct replays a recorded trace through the same machinery and asks a different question, which is whether the decisions were legal rather than whether the defense held.

Audit is the posture that pays for the tunnel. Section 4.6 says identity delegation erases per-consumer attribution at the forge, so the trace is the only artifact that can answer "who did this, under which capability, against which budget" after the fact. An audit is therefore not a nicety. It is the compensating control for the strongest role in the design, and without it the tunnel is a place where accountability goes to disappear.

The trace is also what makes the gate cheap. A trace is a file, so a CI job can diff one, replay one, and refuse a change in decisions without ever dialing. That is the trick eyestruct plays with its committed visual memory and the trick crashtest plays with its ledger: the proof is a committed artifact, not a live check.

One rule: **a trace is written before the forward, not assembled after the run.** A record reconstructed at the end is a summary, and a summary is what you get when you could not afford a record.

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

## 6. The contracts

Two contracts, and they answer different questions. The behavioral one says what a pipe must do. The surface one says what a consumer may depend on, and that second one is the half that turns a harness into something a stranger can build on.

### 6.1 The behavioral contract: five normative properties

memstruct set the pattern for this: a short list of properties a conforming implementation must hold, checkable without reading the implementation. A conforming pipe holds all five.

1. **Conservation.** Every accepted event is forwarded, merged, or dropped with a named reason. Nothing vanishes silently.
2. **Last write wins per key.** Coalescing preserves the final state for the key. No intermediate state is forwarded unless the policy declares it.
3. **Idempotence.** Replaying an event with the same delivery identity produces one effect. GitHub does not redeliver failed webhooks automatically, so redelivery is a human act, and a human act must be safe.
4. **Budget boundedness.** A pipe never exceeds its declared budget. On exhaustion it defers with a named reason and never silently drops.
5. **Ordering per key.** Forwarded order matches arrival order, modulo declared coalescing. A force push is never coalesced across, because a non-fast-forward means an intermediate commit may be pinned by an open pull request.

Each property is testable in-process against a virtual rendering, which is what makes the whole thing gateable rather than aspirational.

### 6.2 The surface contract: what a consumer may depend on

A consumer that provisions a pipe is betting on behavior it cannot see. So the surface is versioned and frozen the way packstruct's manifest is frozen, with the same discipline: a wire change is a bump, an additive verb keeps the marker, and a removal needs a deprecation window and a named replacement.

| surface | promise | marker |
|---|---|---|
| the pipe grammar | the fields a pipe entry may carry | `schemaVersion: 1` in the pack manifest |
| the host record | `{ ok, verb, class, ... }`, refusals by namespaced code, never throwing | `contract: 1`, the railyard shape |
| the verdict vocabulary | HELD, SHAPED, LEAKED, BOUNDED, plus `skipped` and `unreadable` | `pipes: 1` |
| the ledger | `pipeledger.json` keeps its shape, and an accepted risk never re-alarms | `ledger: 1` |
| the trace | a recorded run replays to the same decisions | `trace: 1` |
| the pack convention | `implements: packstruct@1` | the packstruct receipt row |

The marker is a promise about the wire, not about the version. A consumer pins the marker and takes patch releases freely, which is the only arrangement that lets a safety layer be both stable and fixable.

Two rules make the promise real rather than decorative. A new verb is additive and never changes an existing record shape, which is railyard's ruling and the reason its marker has held at `contract: 1` across four minor versions. And a spec page that describes behavior the harness cannot run is a bug in the spec, so the grammar freezes at what ships rather than at what is imagined.

## 7. Where it sits

### 7.1 The roster, deliberately deferred

The first instinct was to write a member record with `role: arm` and a `needs: packstruct` floor, because that is what every arm holds. That record is wrong for this project, and the reason is structural rather than cosmetic.

A member is governed by the roster and rendered by govstruct. A layer that may carry vant's and railyard's traffic, and that other consumers may depend on independently of the family, cannot be a subordinate of the thing it carries. Membership would make the transport answer to the roster, and the roster would then be describing a dependency it does not control. The family's own vocabulary already has a place for this shape: `family.json` carries an `adopters` list for declared integrators that are not members, and the existing entry records its mode and its honest `UNCHECKED` state rather than passing silently.

So the split:

| question | answer now |
|---|---|
| is the name claimed | yes, in `names.reserved`, before any code |
| is there a member record | no, and the absence is recorded with its reason |
| is there an adopter row | a candidate, once a consumer actually binds to the surface |
| does it hold `needs: packstruct` | no. It implements the packstruct spec, not the package |

That last row is what lets the layer sit above. A conforming host shares a file convention, not an implementation: crashtest and poststruct both host v1 with no shared code, and packstruct's README says so in as many words. pipestruct does the same. It cites `implements: packstruct@1`, takes a receipt row in packstruct's family lanes table, and imports nothing.

The dependency direction inverts for specs, which is correct and cheap. It never inverts for packages, which would be a cycle. If pipestruct ever needs to import govstruct or railyard to work, the design has drifted and the answer is a spec, not an import.

The consumers still declare the relationship from their side, which is the direction that stays honest: vant and railyard name pipestruct in their own records, and pipestruct does not name them back. A layer above the family is described by its consumers, not by itself.

Two prose corrections still land with the reservation, because both are hand-copied numbers on truth surfaces:

- railyard's PRD says "the five arms" and lists five. The roster has carried six since tresridge.
- `family.json` `names.reserved` still lists `flowforge`, which was renamed `coreforge` (railyard PRD section 7). Reserving `pipestruct` is the moment to retire the ghost.

### 7.2 The connector seam

railyard's `lib/connectors/` already has the registry, the contract, and two entries: `cli` and `github`. Its `github.js` header says it is a shape receipt of vant's, reduced to what the yard needs, and it can only speak one provider. vant carries five provider connectors plus `remote.js` for about 2,650 lines of transport across six files.

pipestruct implements `lib/connectors/CONTRACT.md`: the `{ ok, verb, class, ... }` record, namespaced refusal codes, never throwing, a missing tool reported rather than crashed. Then it registers as a third factory. The registry is a table of lazy factories, so an external one costs a line and creates no dependency in either direction, which is the only way a layer above the family can also be a connector inside it. The result is one transport contract with several adapters instead of two implementations and five unshared providers.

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

Once it carries more than one consumer, pipestruct stops being a component and becomes a custodian: the most privileged process in the picture and, if careless, the softest. A hook in the transport path sees every payload and sits next to every credential, and a shared pipe is a shared blast radius.

- **Tenant isolation is the product.** A provisioned pipe has its own budget, queue, state, keys, and receipt chain. A pipe that can observe another tenant's payload, or spend another tenant's budget, is a LEAKED finding against pipestruct itself rather than against the tenant.
- **Revocation is a first-class verb.** A provisioned pipe can be destroyed, and destroying it revokes its armed key and its state in one step with a receipt. A pipe that cannot be revoked is a credential that cannot be rotated.
- **Virtual by default.** Every non-virtual rendering requires `armedByKey`. An unarmed pipe that reaches a real endpoint is a LEAKED finding by definition, not a configuration accident.
- **No credential passthrough.** A pack receives a redacted view of the request. The token stays in the rendering, which is host code, never pack code.
- **Receipts, not invention.** Every decision emits a receipt. A read that answers from a cache says so.
- **Loopback by default.** If pipestruct grows a server face, it binds `127.0.0.1` like railyard's headless door, and an off-loopback bind is an explicit, reviewed act.
- **Fail open on the forwarding path.** If pipestruct is down, pushes must still reach the forge. A gatekeeper on the contributor path that fails closed is a single point of failure for shipping. The one exception is a security gate, which fails closed by nature and must be named as such.

## 9. Scope, v0.1

Ship the harness, the contract, and three packs, with slot A wired:

1. The harness: config load, pack load through packstruct's rules, virtual rendering, receipt and ledger.
2. `pipe-conditional-cache`: authenticated conditional requests, 304 counted as free, ETag and `If-None-Match` stored per endpoint.
3. `pipe-write-coalesce` and `pipe-tree-squash`: temporal merge by key with a max-wait ceiling and force-push exempt, plus the semantic squash that turns many writes of one tree into one commit. Only `squashable` operations may enter the second, and a `serial` operation that reaches it is a refusal.
4. `pipe-mutative-pace`: one second between mutative requests, serialized queue instead of concurrent, `retry-after` obedience.
5. `pipestruct admit` as a pre-push face, and the five contract properties as the battery.
6. The two migrated crashtest attacks (`burst-wall`, `cost-amplification`) as the seed corpus.
7. The control plane in its smallest honest form: `pipestruct provision` and `pipestruct revoke` over a local registry, single tenant, with the isolation boundary designed now and exercised when a second consumer exists. A tenancy test with one tenant proves nothing, which is why the boundary is named as designed rather than proven.
8. The surface markers from section 6.2, emitted and verified, because a promise that is not checked is a comment.

## 10. Non-goals

- Running jobs. railyard's ci-runners page owns the runner question.
- Being a relay. vant and gistory keep theirs.
- Owning the roster. railyard and govstruct do.
- A general HTTP proxy for arbitrary traffic. The unit is a declared pipe with a policy, not a man in the middle.
- Real sockets in tests. The harness invariant is zero sockets, and a test that dials is a bug in the test.
- Hosting other people's tenants in v0.1. The registry is local and single tenant. Multi-tenant hosting is a v0.2 question and it needs the isolation test before it needs a server.
- Importing family packages. Specs yes, packages no (section 7.1).

## 11. Open questions

1. **Which tenant does the budget belong to?** A pipe can key on repo, on org, or on agent. Repo is the GitHub-shaped answer and the one a user can reason about; agent is the vant-shaped answer and the one that stops a single loop from starving a fleet. Probably both, with the repo bucket authoritative and the agent bucket advisory.
2. **Where does coalescing state live?** It must survive a restart or a debounce silently becomes a drop. The candidates are a ref in a git repo (the family's usual substrate), a local journal, and the App. The write-ahead discipline vant already uses is the shape to copy.
3. **Does `SHAPED` fail the gate?** My position is no: SHAPED is the pipe doing its job. It is reported and never alarms, the same way BOUNDED does not.
4. **Is `pipe` one profile or two?** A declarative pipe definition and a pack that hooks behavior are different risk levels. If the first release can ship declarative-only, it should, because a definition cannot exfiltrate.
5. **What is the first number to publish?** A PRD that claims to save budget owes a measurement. The honest first receipt is a before-and-after on vant's own sync: requests per hour, and how many answered 304.

### Resolved by the 0.1.0 build

The code answered three of these by construction, so they are decisions now rather than questions. Recorded here so the next session does not re-litigate them.

- **Budget (1).** The budget belongs to the provisioned instance, so it is per consumer rather than per operation. `createBudget(limit)` is created per instance in `src/registry.mjs`, and `assertIsolated` refuses if two instances share one. Repo and agent buckets are a later refinement, and the instance is the bucket that made custody real first.
- **Coalescing state (2).** It lives in the instance's `state` map, which is memory for 0.1.0, so a restart does lose a pending merge. That is a named gap rather than a silent one: the deferral queue carries an expiry, so a lost merge becomes an aged-out event with a receipt instead of a quiet drop. A durable journal is the next step, and the write-ahead shape is already in `src/trace.mjs`.
- **Declarative-only (4).** No. A pack is a JS module that returns a decision, so the manifest is declarative and the policy is code. The mitigation is the closed vocabulary plus the injected transport: a pack cannot dial, cannot sleep and cannot invent a verdict, so the risk a declarative-only release was buying down is bought down by the contract instead.
- **`SHAPED` (3)** stays as written. It is the pipe doing its job, it never alarms, and the audit checks the effect rather than the verdict.

## 12. Receipts

Measured on 2026-12-17 against the trees as they stood, so a later reader can re-derive rather than trust.

| claim | receipt |
|---|---|
| pipestruct is unclaimed in the roster | `family.json` `names.reserved` lists 29 ids, no pipestruct |
| the arms count is stale in prose | roster carries six `role: arm` members; railyard PRD says five |
| an outside integrator already has a declared home | `family.json` `adopters.list`, mode `commit`, honest `UNCHECKED` state rather than a silent pass |
| conforming hosts share a convention, not code | packstruct README: crashtest and poststruct "share only this file convention" |
| `flowforge` is a ghost in the roster | renamed `coreforge` (railyard PRD section 7) and still reserved |
| the fifth profile is sanctioned | packstruct `spec/SPEC.md` section 3, profiles are an extension point |
| the arming field exists and is presence-only | packstruct SPEC section 2, `armedByKey` |
| the rendering lever exists | packstruct SPEC v1.3.0 `requires` / `provides` |
| crashtest already asserts transport in-process | `packs/public/egress-guard-shapes`, zero sockets, decision dialect |
| vant has retryability and no pacing | `lib/remote.js` retryable classification; no queue, no cache |
| the transport duplication is real | vant ~2,650 lines over six files; railyard 64 lines, GitHub only |
| the runner question is already answered | railyard `docs/ci-runners.md` |
| the limits this design targets | GitHub docs: 20 concurrent jobs free tier, 200 cache uploads per minute per repo, 5,000 per hour PAT, App installation 5,000 floor to 12,500 cap, 304 free, one second between mutative requests, no automatic webhook redelivery, ten second webhook timeout |
