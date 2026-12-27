# labs/TASKS.md - pipestruct

Last updated: 2026-12-27 (thirty-seventh refresh: 962 tests, version 1.1.1, doctor PASS, v1.1.1 tagged and published, two lint fixes folded into the patch)

The queue is ordered so that no item needs a later item to be true. P0 needs no code. P1 needs no harness. P2 is the first thing that runs.

## Landing queue

### P0 - claim the ground (no code, one sitting)

- [x] `npx govstruct names pipestruct --network` and record the answer. The verb probes npm, GitHub, and the roster. `pipestruct` is not in `names.reserved` today, so this is the first fact to establish and the one that can still change the name. Receipt: the verb's output pasted into the work log.

  Two of the three probes are answered, and the third is blocked by the environment rather than by the name:

  ```console
  $ npx --yes govstruct@latest names pipestruct --network
  REFUSED [E_CONFIG_MISSING]: no govstruct.config.json at /workspace/project/pipestruct/govstruct.config.json
  ```

  `govstruct names` reads its roster from a config that lives beside the family, not beside the host, and railyard is not cloned in this workspace, so the verb cannot run here. The probes it would have made were made directly:

  ```console
  $ curl -s -o /dev/null -w "%{http_code}" https://registry.npmjs.org/pipestruct
  404
  $ curl -s -o /dev/null -w "%{http_code}" https://api.github.com/repos/dhaupin/pipestruct
  200
  ```

  The npm name is unclaimed, and the GitHub repository exists under `dhaupin`. Nothing blocks the name. The roster half stays open until railyard is checked out, which is the same checkout T2 needs.
- [ ] Reserve the name in railyard's `packs/public/family/family.json` `names.reserved`, and retire the ghost `flowforge` in the same commit, since it was renamed `coreforge` and a reserved name for a member that no longer exists is drift of exactly the kind the family refuses.
- [x] Stamp the tree: `monoforge new ./pipestruct`, then fill every factory placeholder. The doctor refuses an unfilled one, so this is done when `monoforge doctor ./pipestruct` is green, not when the files exist. The README pitch and the record blurb both come from PRD section 1.1, so the positioning is written once and copied nowhere by hand. Done: `npx monoforge doctor .` reports 0 fail(s), 2 warn(s), the second being the git-dirty warning before the first commit.
- [ ] Record the deferral instead of a membership: no member record, and the reason written where the roster would be read (PRD section 7.1). A member is governed by the roster, and a layer that may sit above the family and carry vant's and railyard's traffic cannot be its subordinate. The name reservation is the claim; an `adopters` row is the answer once a consumer actually binds to the surface. Gate: none, because there is nothing to gate yet, and inventing one here would be the vacuous green the family refuses.
- [ ] Fix the stale arm count in railyard's PRD (says five, roster has carried six since tresridge). Same commit as the reservation, because prose and roster disagreeing is the drift the frame's doctor exists to refuse. pipestruct is deliberately not in that count, so the correction is six and stays six.

### P1 - the spec surface (no harness needed)

- [x] `packstruct/profiles/pipe.md` plus the section 3 row. Write it the way `scenario.md` is written: declare the module shape here, link to the authoritative contract in this repo, never copy it. Done in packstruct 1.3.0 (`#147`, SPEC v1.4.0 row 10); this repo pins 1.3.0 in #306, and `test/packstruct.test.mjs` reads the installed page. Gate: `npx packstruct lint packs/` over this repo's own packs.
- [x] `docs/reference/pipe-contract.md`, the host-owned authority: what `ctx` carries, the five normative properties from PRD section 6, the verdict vocabulary, the ledger shape, and the two honest non-verdicts. Done: the page ships, and `npm run lint:docs` is green over it.
- [x] `spec/refusals.json` with namespaced `pipestruct_*` codes, and a `src/refusals.mjs` that refuses to emit an unregistered code. Copy monoforge's shape: a typo cannot become a logged refusal. Exit codes 0/1/2. Done: 23 codes registered, and an unregistered code raises `unregistered_code` rather than logging.
- [x] `spec/trace.md`: the trace record, the three postures (live, simulate, audit), and the four disclosure tiers, with the rule that a tier never widens silently. The trace shape is a marker (`trace: 1`), because a replay that disagrees with its record is the failure mode worth naming.
  Receipt: `spec/trace.md`, every row citing the engine, and the replay posture bug it found (a replay wrote `live` into its own record).
- [x] `spec/SPEC.md` for the pipe grammar itself: pipe, policy, rendering, key. Keep it to what v0.1 ships, so the spec cannot describe a pipe the harness cannot run. It also carries the two taxonomies from PRD section 4.8, because a pack author cannot classify an operation without them: the operation classes (`squashable`, `coalescible`, `serial`) and the four drop outcomes (`hard`, `soft`, `slow`, `degrade`), with the rule that a mutation is never dropped.
  Receipt: `spec/SPEC.md`, the `pipe` profile contract with engine receipts per row, plus `spec/conformance/cases/` run by `test/conformance.test.mjs`. It found one real hole on the first run: a raw decision object bypassed the vocabulary, so `unknown_verdict` was never thrown in process. Fixed at the decider boundary.

### P2 - the harness (first running code)

- [x] `lib/harness.mjs`: config load, pack load through packstruct's rules (manifest first, entry must exist, id collision refuses), and the virtual rendering. Zero dependencies, zero sockets. Done as `src/harness.mjs` with `src/packs.mjs`; the manifest rules are enforced by `src/lint.mjs` natively, so the gate needs no install step.
- [x] The five properties as the battery, one test each, each with a fixture that breaks it. A property with no failing fixture is a wish. Done: `test/properties.test.mjs`, one test per property, each asserting the failure it forbids.
- [ ] The ledger: `labs/pipeledger.json` write, verify, and the gate rule (fail on new LEAKED or HELD-to-LEAKED regression, never on an accepted risk). Copy `crashledger.json`'s semantics, not its code.
- [ ] The differential guard: a pack whose control defers or drops returns a vacuous result and never HELD. Negative test required, because this is the rule the lazy implementation defeats.
- [x] `bin/pipestruct.mjs` dispatcher plus `lib/verbs.js` as the one door, CLI first. MCP and headless come later and project the same table. Done as `bin/cli.mjs` projecting `src/verbs.mjs`, with exit codes 0 held, 1 finding, 2 refusal.
- [x] `lib/registry.mjs`: provisioned pipe instances in their smallest honest form, `provision` and `revoke` over a local single-tenant registry. Design the isolation boundary now (own budget, own queue, own state, own receipt chain) and mark it designed rather than proven, because a tenancy test with one tenant proves nothing. Done as `src/registry.mjs` with `assertIsolated` as a real check. Isolation is still designed for one tenant, and it says so.
- [x] Attribution in every forward: the consumer, the capability, and the budget line it drew on. Identity delegation is what makes custody real and it is also what erases per-consumer attribution at the forge, so the receipt chain is the only place that record can exist. A forward without attribution is a LEAKED finding.
  Receipt: `attribution` on every receipt and every trace plan, and `audit` property 5: a forward without attribution is a LEAKED finding. `test/attribution.test.mjs`.
- [x] A maximum age on every deferral, enforced, with an aged-out event reported as LEAKED rather than deleted. The negative test is a slow drop whose age expires, because that is the case a queue with no age turns into a silent loss. Done: `deferEvent` refuses without a maximum age, and `expire` names what aged out.
- [x] The trace writer, write-ahead: the record lands before the forward, so a crash cannot leave a forward with no record. Replay is the same harness with a trace as its input, and `pipestruct audit` reads a trace offline against the five properties. Done: `src/trace.mjs`, write-ahead, with `audit` and `replay` as the other two postures.
- [x] Tier enforcement on the instance, with `staging` bound to the virtual rendering so a `staging` pipe cannot dial by construction. Widening a tier is a reviewed verb with a receipt, never a config edit. Done: `staging` refuses any rendering that dials, which is the sharper reading of the rule, and `widen` refuses without a grant.

### P3 - the four packs (v0.1 scope)

- [x] `pipe-conditional-cache`: authenticated conditional requests, ETag and `If-None-Match` stored per endpoint, 304 counted as free and reported as SHAPED. This is the biggest single win for a user treating the forge as a database, so it goes first.
- [x] `pipe-write-coalesce`: per-key trailing debounce, `maxWaitMs` ceiling so continuous load cannot starve the merge, force-push exempt, conservation checked. Properties 1, 2, and 5 are the test set.
- [x] `pipe-mutative-pace`: serialized queue instead of concurrent requests, one second between mutative calls, `retry-after` obedience, `x-poll-interval` honored. Properties 3 and 4 are the test set.
- [x] `pipe-tree-squash`: the semantic squash, and the single biggest win available. A vant brain is a directory of markdown and a sync is usually many writes of one tree, so N file writes become one commit with an identical result. This is the pack the whole project was originally argued for, and it is a different mechanism from `pipe-write-coalesce`: that one merges by time, this one merges by meaning. Only operations classified `squashable` may enter it, and a `serial` operation that reaches it is a refusal, not a merge.
- [ ] Migrate `burst-wall` and `cost-amplification` out of crashtest into pipestruct packs, with crashtest's catalog updated in the same wave so no finding is double-owned. Receipt: both repos' suites green, and the crashledger shows the two findings retired rather than lost.

### P4 - the integrations (needs P2 green)

- [ ] Implement `railyard/lib/connectors/CONTRACT.md` and register as a third factory in `railyard/lib/connectors/index.js`. The record shape, namespaced refusals, never throw, a missing tool reported. Gate: `connector.list` reports it and railyard's suite stays green.
- [ ] The srv adapter contract: an out-of-process worker over NDJSON stdio, modelled on crashtest's WordPress spike and vant's `*-srv` connectors. One worker in a second language is the proof that flexibility did not cost the zero-socket invariant.
- [ ] One fam adapter, against a sibling contract and never a sibling package: a govstruct render or a railyard verb. If it needs an import, the adapter is wrong and the contract is missing a field.
- [ ] Write the relay receipt before touching either relay: render vant's `web/relay` and the r/2 webhook route, plus gistory's `sync-relay-shapes`, as pipes in one table. This is the describe half of describe-then-converge, and it is the deliverable that stops a fourth relay.
- [ ] Point vant's `remote.js` at the `forge` rendering for one provider behind a config flag, and publish the before-and-after: requests per hour and how many answered 304. One provider, measured, is worth more than five providers claimed.
- [ ] Add pipestruct to vant and railyard's own records, from their side only. The dependency is declared by the consumer and never claimed by the layer, so the arrow points down and the thing above stays a spec to the family rather than a member of it. If nothing in the family names pipestruct, the integration is prose.
- [ ] The isolation test that matters: two provisioned pipes in one registry, proving that neither can read the other's payload, spend the other's budget, or append to the other's receipt chain. Write it before a second tenant exists, because after it exists the test tends to get written to pass.

### P5 - the CI slot (v0.2 headline)

- [ ] Slot A: `pipestruct admit --ref` as a pre-push face. A defer means batch now and push once. No server, no App, ships whenever P3 is green.
- [ ] Slot B: the dispatcher. Webhook in, durable record, decide, `workflow_dispatch` the winner. Acknowledge in under ten seconds or events are lost, because GitHub does not redeliver a failed webhook. The heavy matrix moves behind `workflow_dispatch` in the same change.
- [ ] Slot C: job zero. `pipestruct admit --sha` exits 0 with a receipt on defer, and fails by name on an exceeded budget. This is the budget-as-a-check path, and it is the one that turns a 403 in the middle of a run into a named failure at a known point.
- [ ] A CI recipe page under `docs/` with all three slots, the trigger-surface change they assume, and the one thing railyard's ci-runners page already settled (do not point a public repo at a self-hosted runner).

## Blocked on

- **P4's vant leg** is blocked on a decision about where coalescing state lives (open question 2). A local journal is a weekend. A ref is a week and the family's usual substrate. The App is neither.
- **P5's slot B** is blocked on a host and a GitHub App registration. Both are the owner's, and neither is code.
- **P4's relay receipt** is blocked on nothing, which is why it is the best next thing after P3 regardless of what else slips.

## Decisions needed from the owner

1. **The budget tenant.** Repo, org, or agent. Repo is the GitHub-shaped answer a user can reason about; agent is the vant-shaped one that stops a single loop starving a fleet. Recommendation: repo authoritative, agent advisory.
2. **Declarative-only for v1.** A pipe definition cannot exfiltrate. A pack that hooks behavior can. Recommendation: ship declarative-only in v0.1 and let hooks wait for a real need, because the first hostile pipe pack will arrive eventually and the arming ceremony should already be proven by then.
3. **Does SHAPED alarm?** Recommendation: no. It is the pipe doing its job, reported and never gating.
4. **The first published number.** The PRD claims a budget saving and owes a measurement. Recommendation: vant sync, one provider, requests per hour before and after, with the 304 count named.
5. **Does pipestruct ever join the roster?** Recommendation: no, and write the answer down once so it stops being reopened. If it later needs a member for a mechanical reason, such as a govstruct render or a compliance row, the honest move is an `adopters` entry plus a spec, not a role change. The only thing that would force membership is pipestruct becoming something the family governs, which is the opposite of sitting above it.
6. **The default tier for a new pipe.** Recommendation: `staging`. It is the only tier where the transparency promise and the safety invariant are the same fact, so a consumer can prove behavior before delegating a credential to it.

## Work log

Newest last, the coreforge convention.

### 2026-12-17 - the PRD, and the three findings that came out of writing it

**The project started as a runner and that was the wrong word.** railyard's `docs/ci-runners.md` already answers the runner question end to end, from concurrency groups through an ephemeral self-hosted runner with a systemd unit and a billing backstop, and it closes by naming the cheapest posture for a tree shaped like this one. So the runner leg is settled practice, not a product. What is not settled is the transport: the pacing, the coalescing, the conditional cache, and the receipt. That is the product, and it is a fraction of the runner that was originally sketched.

**Three findings from reading the trees, each recorded because each is drift rather than taste.** First, `pipestruct` is absent from `names.reserved`, which is the one fact that can still change the name, so `govstruct names` is the first item in the queue rather than a formality. Second, railyard's PRD says "the five arms" and lists five while the roster has carried six since tresridge, which is a hand-copied number on a truth surface and therefore the exact class the family refuses. Third, `family.json` still reserves `flowforge`, which was renamed `coreforge`, so reserving `pipestruct` is the moment to retire a ghost name in the same commit.

**The shape came from crashtest, not from the relay.** `packs/public/egress-guard-shapes` is a pipe test living in the attack arm: it fires a hostile corpus at the target's own guard route, reads the decision dialect, and refuses to count a blanket-deny guard as a pass. Its manifest says "zero sockets: the guard answers in-process, the pack never dials." Two of its rulings transfer whole, and they are now pipestruct law: a throttle that stops everything proves nothing, so every pipe pack carries a control that must pass; and `skipped` and `unreadable` are honest non-verdicts that never color a ledger. The crashtest arm also already ships `guards/burst-wall` and `volume/cost-amplification`, which are transport assertions in a defense catalog, so pipestruct starts with a corpus instead of a blank page.

**Nothing was measured about pipestruct, because nothing exists.** The receipts in PRD section 12 are measurements of the family as it stands today: roster counts, line counts across vant's six transport files, the packstruct extension-point text, and the published limits the design targets. The first receipt this repo owes is a before-and-after on vant's own sync.

### 2026-12-17 (later) - the role changes: rogue, and above

**The first draft made pipestruct an arm, and that was the wrong side of the dependency.** An arm is governed by the roster and rendered by govstruct. This layer may carry vant's and railyard's traffic and may be depended on by consumers who are not in the family at all, so membership would have the roster describing a dependency it does not control. The member record came out and a deferral went in, with the reason written where the roster would be read. `family.json` already carries an `adopters` list for declared integrators that are not members, so the vocabulary for this shape exists, and its honest state is `UNCHECKED` rather than a silent pass.

**The rule that makes "above the family" work is specs yes, packages no.** A conforming pack host shares a file convention, not an implementation, and packstruct's README says so in as many words: crashtest and poststruct host v1 and "share only this file convention". So pipestruct can cite `implements: packstruct@1`, take a receipt row, and import nothing. The dependency inverts for a text file, which is cheap and correct. It never inverts for a package, which would be a cycle. That also corrected the first draft's claim that pipestruct "composes crashtest's harness primitives", which was a package dependency in disguise; the posture is implemented against the contract, and crashtest is at most a dev dependency for the seed corpus.

**The product shape sharpened into a VPS of pipes.** The unit is not a pipe in general but a provisioned pipe instance that does not otherwise exist for a consumer, with its own budget, queue, state, keys, and receipt chain: allocated, armed, audited, and revocable. That promoted the threat model from "the transport is privileged" to "the transport is a custodian", so tenant isolation and revocation are the product rather than hygiene. It also added the second half of the product, a versioned surface contract with markers, because a consumer that provisions a pipe is betting on behavior it cannot see, and a promise that is not checked is a comment.

**v0.1 stays single tenant and says so.** The isolation boundary is designed now and proven when a second consumer exists. That is written as a named state rather than a green check, because a tenancy test with one tenant proves nothing.

### 2026-12-17 (later still) - the layer model, and the word that needed correcting

**The network framing holds, with two corrections.** Proxy, tunnel, routing and firewall all describe something real here, and none of them is a socket, which matters because each metaphor imports an assumption that does not survive contact with an in-process harness. The proxy is call-level, so it can never be bypass-proof: a library that calls the forge directly is invisible, and no policy changes that. Enforcement is therefore "the credential lives here" rather than "the traffic must pass here", which moves the load onto the tunnel.

**The tunnel is identity delegation and it is the strongest part of the model.** You cannot throttle someone else's token, only your own, so pipestruct holds the credential (a GitHub App installation, not a personal token) and the consumer holds a capability. That is what makes budget custody real rather than advisory. It also has a cost worth designing rather than discovering: centralizing identity erases per-consumer attribution at the forge, because the forge's log will say pipestruct did everything. The receipt chain is the only place that record can be rebuilt, so attribution became a task with a LEAKED finding behind it.

**"Completely flexible" needed a division, not a compromise.** A layer with no invariant is a man in the middle, so flexibility moved into the pack and invariants stayed in the host: the five properties, the arming ceremony, a named reason on every drop, and an owner on every accepted risk. A pack that needs one of those relaxed is a host change under review.

**Two taxonomies fell out of the two examples.** Squashing needs an operation class, because meaning rather than volume decides: `squashable` (N file writes into one commit), `coalescible` (last wins), `serial` (a comment, a review, a release). Two comments cannot become one without lying. And slow dropping needs four named outcomes with legality per class, because a deferral that never expires is a black hole: every slow drop carries a maximum age, and an aged-out event is a LEAKED finding rather than a quiet deletion. The rule that cuts across all of it is that a mutation is never dropped, only merged, deferred, or refused by name.

**The semantic squash got its own pack.** `pipe-write-coalesce` merges by time and `pipe-tree-squash` merges by meaning, and the second one is the case the project was originally argued for: a vant brain is a directory of markdown and a sync is usually many writes of one tree, so many writes become one commit with an identical result.

### 2026-12-17 (closing) - five requirements, one artifact chain

**The five requirements are not five features, they are one chain.** A pack defines a pipe, the pipe makes a decision, the decision emits a trace, the trace feeds a receipt and a ledger, and the same trace replays in simulation or reads in audit. The disclosure tier decides who may see the trace. Once it is written that way, simulation is not a mode bolted on for testing, it is the second posture of the artifact that a live run already produces.

**Flexibility is the adapter, and srv is the adapter that preserves the invariant.** Three kinds: fam (a sibling contract, in process), connector (a host connector contract, dialing only if the connector does), and srv (an out-of-process worker over NDJSON stdio). The srv kind is the important one, because it means the zero-socket invariant was never a limit on languages or processes, only on dialing. Both precedents already exist in the family: crashtest's `wordpress: { wpRoot }` spike and vant's `*-srv` connectors. Nothing needed inventing, which is the best sign the boundary is in the right place.

**The transparency axis was already in the family twice.** The mounts registry runs `public` / `private` / `local`, and the branch slate runs integration / promotion / free-bird. pipestruct runs the same axis as disclosure tiers, and `staging` is the one that earns its place: a `staging` pipe runs against the virtual rendering and cannot dial, so its receipts are publishable by construction. That is the only tier where the transparency promise and the safety invariant are the same fact, which is why it is the recommended default and the right tier for a CI gate.

**The trace is the compensating control for the tunnel, not a logging feature.** Section 4.6 already recorded that identity delegation erases per-consumer attribution at the forge. The trace is therefore the only artifact that can answer who did what, under which capability, against which budget, after the fact. Writing it before the forward rather than assembling it after the run is the difference between a record and a summary, and a summary is what you get when you could not afford a record.

**packstruct supplies the extension frame and needed no new grammar.** The fifth profile is sanctioned by section 3, `requires` and `provides` carry the rendering set, `armedByKey` carries the arming ceremony, and `armedCoverage` carries the armed end-to-end row. All four already exist and are already proven by two hosts. The extension frame was the one part of this design that required no design.


### 2026-12-17 (built) - the harness, and three rules that changed on contact

**The doctor stamped the tree, and the stamp already knew the shape.** `monoforge new` refused a directory that held prose, then filled sixteen files and a manifest, and its `test.yml` was written for a CLI with a `lint` verb over a tiered `packs/` tree. So the shape was not a decision, it was a fact to satisfy, which is the useful kind of constraint. `npx monoforge doctor .` is now green.

**A pack that decided correctly was blamed for a harness bug.** The conditional cache returned SHAPED and the test read HELD, because the harness pushed a receipt in the loop and again from the settle path, so every forward appeared twice and the first event answered for the second. One decision is one receipt, and only the branch that owns the action may write it. That is now in `AGENTS.md`, because a record written twice is worse than no record.

**The audit was stricter than the policy.** The first last-write-wins check demanded one forward per key, which contradicts the force push exemption. The rule was wrong, not the pack: last write wins means the effect that survives is the final write, and an earlier forward is legal when it is a named exemption. An audit that forbids legal policy is an audit that gets switched off.

**`staging` had to be re-read.** The first rule was "staging must be virtual", which refused a local file write. The actual invariant is "staging never dials", and a file write does not dial. One rule, read precisely, and the refusal code was renamed to `staging_dials` so the name cannot drift from the meaning.

**The first consumer exists, and it is a real binding rather than a sketch.** `examples/dotthis-consumer/` reads a `.this` tree and emits the events a pipe would carry. The four states map onto the four tiers as the identity function, because a state and a tier are the same claim about who may read the thing. Kinds are split into values (`brain`, `origin`, `recipe`) which may be squashed and events (`receipt`, `snapshot`, `tombstone`, `claim`, `grant`, `approval`, `escalation`) which may not, with an explicit allowlist so an unclassified kind defaults to serial. Two refusals come straight out of the other spec: `this_ref_staging` for rule 7, and `undeclared_kind` for a record the manifest cannot explain. Against the real `dhaupin/.this` tree it reports zero events, which is the honest answer because that tree holds no records yet.

**Still open, and named rather than skipped:** the ledger (`labs/pipeledger.json`), the differential guard, per-forward attribution, `spec/trace.md`, `spec/SPEC.md`, and the `burst-wall` and `cost-amplification` migration out of crashtest. None of them are blocked; all of them are next.

### 2026-12-21 - the four doors, and a first publish that answers `--version`

**The doors the review named were all one bug at four addresses.** `fabric`, `hooks`, `mash` and `table` each read a caller's declaration with a destructuring pattern before checking its shape, so a `null` entry, a missing `may`, an `id` of `5`, or a `"when": []` was a stack or a silent drop where the contract promised a refusal. `"when": []` was the worst of the four: `typeof [] === 'object'` let it past the loader, `Object.entries([])` is empty, so the rule matched every event and shadowed the fallback the loader exists to require, which is the exact failure the fallback rule was written for. A destructuring pattern is a promise that the shape is already right, and the lesson is one level below "a rule enforced at one door is not enforced": **a declaration read before it is checked is a stack waiting for a `null`.**

**The table rule had to land in three engines or it was not a rule.** The JavaScript fix refused `[]` and `{}`, but PHP decodes both to the same empty array and the Python port had no `when` check at all, so the new conformance cases went red on both ports until each held the same rule at load. That is the dialect test doing its job: a rule that only the reference engine keeps is a rule a ported pack loses.

**The first publish had no `--version`.** `pipestruct version` was the only spelling, so `--version` and `-v` came back `pipestruct_unknown_verb`, which is the first command a new installer runs. Both flags answer like the verb now. The rest of the publish path was verified by packing the tarball and installing it into a clean project: every documented specifier resolves, the JSON surfaces need the ordinary `with { type: 'json' }`, `pipestruct/src/<name>` is the wildcard form, and the rendered publish lane's battery is satisfied by the runner image (`ubuntu-latest` carries PHP 8.3 and python3, which the two ports need).

## P6 - the security posture across the family

The working set is `.this`, coreforge, vant, memstruct, govstruct and eyestruct. The reading, the probes and the four findings live in [`labs/security-posture.md`](./security-posture.md).

- [x] Read the trust boundary of each repo and probe the surfaces that cross it: secrets in tree, exec, egress, path handling, supply chain, fail-closed discipline.
- [x] SEC-01, coreforge: a markdown link carried a script-capable scheme, which is stored XSS on every stamped site. Fixed in both renderer copies with six tests, green at 589 tests / 0 fail on a tree with dependencies installed. Local only, not pushed.
- [ ] SEC-02, vant: one egress filter, twelve outbound modules. The fix is a chokepoint in pipestruct, not twelve call sites. This is the strongest argument for the project so far.
- [ ] SEC-03, `.this`: a password in an artifact filename is permanent once a snapshot holds it. Producer change in vant, then a spec refusal so the next producer inherits the rule.
- [ ] SEC-04, dotthis: two floating action pins against a family that pins SHAs.

## P7 - the extension surface, and the mitigation packs

The frame is extended by strangers, so the extension surface is the attack surface. The normative page is [`docs/reference/extension-layers.md`](../docs/reference/extension-layers.md).

- [x] Five layers, three required: `adapters/`, `connectors/`, `srv/` must exist, and `packs/` plus `services/` are how the rest arrives.
- [x] The capability matrix as the contract. The layer decides what a module may do, so the blast radius is the path rather than a promise in a README.
- [x] `src/layers.mjs` and `pipestruct layers <root>`: the source is read and never imported, so a hostile contribution cannot execute during the gate.
- [x] `services/` for anything that must stay alive. The four levers are pure, so a clock had nowhere to live, and a service that cannot stop is now a refusal instead of a leak.
- [x] One reference module per required layer, and `srv/http` writes the baseline header set on every response.
- [x] `packs/public/pipe-header-policy`: CSP, CORS and the baseline headers as a pipe a consumer installs rather than a paragraph it remembers.
- [x] `packs/public/pipe-secret-scan`: a credential shape is refused before it reaches the network or a history, and the refusal names the pattern and the path and never the value. A payload too deep or too large to scan is refused rather than passed, because a control that reports clean on a payload shaped to avoid it is worse than no control.
- [ ] The rest of the mitigation class: cookie scope, redirect bounds, destructive-operation grants, token scope bounds, content sniffing. One small pack each, each with a test that asserts the refusal.

## P8 - the answer to "what is this"

Nobody knows yet, and that is fine, but the raw material has to exist before the answer does. [`labs/why.md`](./why.md) is that raw material: what hurt (a memory-first agent pointed at a git repo), why the fix did not belong in the tool that hurt, why portable and top-of-stack, and the coverage matrix that turns "this prevents a user from wrecking their forge" into a table with a receipt per row.

- [x] The origin, the four punishment gradients (primary limit, secondary limits, abuse detection, CI minutes), and the reason a control inside the tool it protects gets bypassed.
- [x] The coverage matrix: failure mode, what happens without a chokepoint, what covers it, what the receipt says.
- [x] The gaps named as the path, and the adopter ladder with rung three marked as the honest unknown.
- [x] The roles, named: router, firewall, classifier, proxy, and a policy that is extensible over a frame that is not. See [what-it-is](../docs/reference/what-it-is.md). Two of the five are marked as not yet earned, and the closed frame is now a test rather than a claim.
- [ ] Rewrite `why.md` when rung three has an answer. It is raw material, not positioning.

## P9 - internally extensible, gated by a registry

The reframe: the frame is not closed, it is extensible at four named points and closed everywhere else. The distinction that survives is between extending and forking, because an extension is called by the frame and a fork replaces it.

- [x] `src/hooks.mjs`: four points (`beforeDecide`, `afterDecide`, `afterForward`, `onRefusal`), a declared capability each, and a registry that is the gate. Unknown point, unearned capability, duplicate id and an over-full point are all refusals.
- [x] The invariant, as a rule rather than a convention: a hook returns nothing. Any return value is `hook_rewrite`, because a return value is how a rewrite starts.
- [x] `onRefusal` may only observe, so a hook cannot replace the reason a call was stopped.
- [x] A hook that throws something that is not a refusal fails closed with `hook_failed`. The one exception is `onRefusal`, where a failing observer is swallowed so the original refusal is what the caller sees.
- [x] A pipe with no hooks is unchanged: `hooks` defaults to null and the receipts are identical, which is tested rather than assumed.
- [x] `pipestruct hooks` lists the points and their capabilities.
- [ ] A trace exporter and a metrics hook as the first two real citizens, once there is a transport to observe.

## P10 - the global registry, at three sizes

The claim to support: a stranger builds something cool on this, at the size of a single gate or a whole mesh, and the registry stops the nefarious part from running or touching. One mechanism, not three.

- [x] `src/fabric.mjs`: objects with a kind, groups that compose, six permissions, travelers that are initialized rather than assumed.
- [x] A traveler's authority is its groups intersected with what its layer may ever hold. A group that grants beyond the layer is refused rather than trimmed, because trimming leaves the author believing in a permission that does not exist.
- [x] `admin` is in no layer, so no traveler can hold it and no traveler can grant itself anything.
- [x] No wildcards. A grant on an undeclared object is refused, so a typo cannot grant nothing quietly.
- [x] `runPipe` takes a fabric and a traveler together: under a registry a pipe with no traveler does not run, and a traveler without decide on its pipe does not run. Unmanaged runs are unchanged, which is tested.
- [x] The three sizes are one test: a gate that observes and cannot run, a firewall that decides on one pipe and dials one repo, a mesh where two tenants cannot reach each other.
- [ ] Travelers that persist and travel between processes. Today a registry is built in memory by whoever starts the process, so a traveler is a label rather than a principal. That is the open question, and it is the one that decides whether the mesh rung is real.
- [ ] Sidecars. A `srv` with an adjacent process needs a way to say so, and today it would be a `services` entry with a lifecycle rather than a sibling process.

## P11 - before, during and after

The frame wraps an event. A stage wraps a lifecycle, because CI, a publish and a request all have a before that must be able to stop them and an after that must not be able to change them.

- [x] `src/stages.mjs`: nine stages. `before` decides, `during` decides and dials, `after` observes and nothing else.
- [x] A required step that never ran is `stage_incomplete`, because the usual way a gate dies is that someone deletes a check and the stage still reports success.
- [x] A step returns nothing, the same rule as a hook, and a step that refuses names itself in the stage refusal.
- [x] A stage is an object, so the registry decides who may run one. A stage that both decides and dials is run by a cast of travelers, one per layer, because no layer holds both.
- [x] `pipestruct stage publish before` is in `prepublishOnly`, so the repo publishes through the gate it ships.
- [ ] A `during ci` stage that observes a real run, once there is a transport.
- [ ] Stage receipts written to a durable trace, and a `pipestruct stage audit` that reads them back.

## P12 - an engine, not a family tool

The correction: the family is a working model, not the product. The shipped surface should describe an engine anyone can build on, and the origin belongs in the lab notebook rather than in the README.

- [x] The shipped docs no longer name a consumer. `README`, `docs/index.md`, `what-it-is`, `extension-layers` and `stages` all speak about extensions and levels, and the worked example is labelled as one example.
- [x] The framing: a broker of levels. An extension does not get privilege, it gets access to a level of the frame over a named object, and the registry decides which.
- [x] Registry loaded schema. The shape lives in the registry, the operator loads it before any manifest is read, and an unregistered schema is a refusal rather than a skip.
- [x] A registry is a document, and `load` goes through the same checks as declaring by hand, so a shipped registry cannot arrive with a wildcard grant or a grant on an object that does not exist.
- [x] The publish gate validates every shipped manifest against `pack/1`.
- [ ] A registry document format with a version and a signature, so a registry can travel between machines. That is the same open question as the traveler, and it is now asked twice, which usually means it is the next thing.
- [x] A second worked example that is not a markdown format, so the docs cannot drift back into describing one consumer. Done: `docs/reference/worked-example.md`, four events and the receipts a run actually printed.

## P13 - packs are the on-ramp, and packs are a hooks beast

The correction to P12: decoupling from the family does not mean hiding the extension format. Packs are the format, `packs/public` is the community surface, packstruct is the manifest spec, and `.this` arrives as a pack input. Most people will never write a connector, and that is the design.

- [x] `docs/reference/writing-a-pack.md`: three files, the manifest, the pipe, and the table of what a pack has to ask another layer for.
- [x] A pack may carry hooks: declared in `pack.json` by export name, bound by `loadPack`, run by the harness at the four points.
- [x] Pack hooks are scoped to their own runs. A pack already sees its own pipe's events through `decide`, so a hook on its own pipe is not an escalation and a hook that reached another pipe would be.
- [x] A declared hook the module does not export is refused at load rather than silently skipped, and the manifest gate refuses an unknown point.
- [ ] `.this` as a pack input: a record is a payload, and the frame should not need to know what one is. That is the next format to land, and it lands as a pack rather than as a change to the engine.
- [ ] A pack that demonstrates every hook point, so the on-ramp has a worked example rather than a table.

## P14 - a custom pack and a shipped pack are the same pack

The claim: provenance is not a permission. A firewall pack someone wrote at home and a ruleset we ship are the same object to the frame. Both are allowed only if the registry allows them, and the other layers work the same way.

- [x] `test/provenance.test.mjs`: a pack written outside the repository runs identically, is refused with the same code, is checked by the same manifest gate wherever it sits, and mashes as an equal with a shipped pack.
- [x] `src/mash.mjs`: composition. Strictest decision wins, so a mash can tighten a policy and never relax it. Order of members cannot change the answer.
- [x] A mash is granted by its members, each asserted, so composition adds no authority and cannot smuggle an ungranted pack.
- [x] A refusal inside a member stops the mash and keeps the member's own code, and the receipt names the member that decided.
- [ ] The same provenance test for adapters, connectors, services and hooks, so "the other modifiers, similar" is checked rather than asserted.
- [ ] A shipped mash, being a named ruleset that is a composition, so "supported wild rulesets" has a form rather than being a folder of packs.

## P15 - separate the runtime, and the rest follows

Two claims, one mechanism. The core imports no layer, so it can be released on its own. Customizations run behind a boundary, so the core is not slowed or shaped by them.

- [x] `lintCore` and `pipestruct core`: the core imports no layer, checked in both directions and tested for non-vacuity.
- [x] `runPipe({ decider })`: `decide` is the one pluggable step; trace, budget, levers and settle stay in the core.
- [x] `runWorker`: registry-gated process init, role and rules declared by the parent and checked by the child, events only, contract enforced at the boundary, timeout and kill.
- [x] `docs/reference/runtime.md`: the table of who owns each step, and the honest limit, being a capability boundary rather than a memory sandbox.
- [ ] The same boundary for adapters, connectors and services, so every layer has an out-of-process mode rather than only packs.
- [x] A `pypi` port that shares the refusal codes, with a conformance suite in `spec/` so "the same contract" is checkable rather than aspirational.
  Done: `ports/python/` runs 7 cases and skips 6 (the module packs) with the skip list derived from the case directory, and `test/port.test.mjs` compares receipts field for field. The port found two facts that only existed in JavaScript: the frame's own reason strings and the merge-flush order, both now in SPEC section 4.
- [x] A dialect manifest per port (`ports/<language>/dialect.json`, `dialect: 1`), so coverage is a claim the suite can fail on rather than prose. A skip is a rule plus a reason, the predicted set is computed from the rule, and `test/dialect.test.mjs` fails when the port's report disagrees, when a claimed module has no file, or when the id does not start with the language.
- [x] A checked vocabulary: the conformance report carries `vocabulary`, including a probe that proves an unregistered code comes back as `unregistered_code` rather than travelling to a caller as an invention.
- [x] `worker: 1`, the wire for a pack written in another language (`spec/worker.md`, written before the code). JSON Lines: an `init` gate, one `event` per event, then EOF; `ready`, `decided`, `refused` back. The parent validates the verdict, the action, the announced id and the wire version, and settles everything consequential itself, so a child can lie about its decision but never about the record. `runForeignWorker` takes any executable, `ports/python/pipestruct/worker.py` is the second child, and `test/worker-wire.test.mjs` compares a Python-decided run's receipts with an in-process one, field for field.
- [x] `worker.json` in a pack directory, so the wire is reachable: `pipestruct run --pack <dir>` dispatches to the foreign child, `pack.json` still names the pipe (the registry gate and the id check are unchanged), and `command` is argv rather than a shell string. `test/worker-wire.test.mjs` runs the CLI end to end and compares receipts, plus a missing executable and a malformed `worker.json`.
- [x] `replay` dispatches on `worker.json` too, so a trace from a foreign pack replays through the same child and `mode: 'simulate'` reaches the trace instead of being silently dropped. Done: `test/worker-wire.test.mjs` records a trace in process and replays it through the Python child.
- [x] A **shipped** foreign pack: packstruct 1.4.0 publishes SPEC v1.5.0 row 11, the `worker` profile, so a pack may name a host-native entry. `packs/public/pipe-python-rules` ships `worker.py` as its entry and `rules.json` as its table, `packstruct lint` reports `entry-foreign` as a warning, and `--deep` leaves execution to pipestruct. The worker command runs from the pack directory, and the CLI checks the manifest entry at the foreign door. `test/packstruct.test.mjs` and `test/worker-wire.test.mjs` pin both.
- [x] A third language: `ports/php/` (`php.reference`), PHP 8, no autoloader, `require_once` only. It passes the same seven table cases, skips the same six module packs by the same rule, reports the same 69-code vocabulary with the probe, and matches this engine's receipts field for field through its `parity` command. The port found one fact worth writing down: `spec/refusals.json` maps a code to its description, so the vocabulary is the **keys** - a list would be the same vocabulary written twice.
- [x] The PHP request lifecycle: `src/ledger.php` (schema 2, keyed windows and claims, a separate lock file so the document can be renamed, refusing `ledger_corrupt` rather than starting at zero) and `examples/throttle.php` (`before` decides, `during` acts, `after` observes). `test/php.test.mjs` runs the port's 25 self-checks, starts ten PHP processes against one ledger and asserts exactly the limit is spent, and runs the example end to end. `labs/throttle.md` records the reasoning.
- [x] A `/guides` index and a `run it` nav entry: the four runbooks were reachable only by URL.
- [x] dhaupin/khf-wp#4: the public read gate itself, since #3 was only its description. `includes/read-gate.php` on `parse_request` (before the query), its own `read` flow at 300/min so browsing cannot spend a buyer's write allowance, off by default with a `monitor` mode that measures before it refuses, and exemptions for admin/ajax/cron/REST/XML-RPC/feeds/previews/robots/sitemaps/wp-login/wp-cron/logged-in. `scripts/test_readgate_logic.php` proves 51 assertions with WordPress stubbed and runs without a sandbox; `scripts/test_band86_readgate.sh` adds the live legs and SKIPs them honestly here. #3 closed as superseded.
- [x] The GitHub classifier the premise needs: `connectors/github-rest/classify.js` turns a method and route into `read` / `squashable` / `coalescible` / `serial`, defaults an unknown write to `serial`, and `retryAfterOf()` turns a 403 or 429 into the forge's own number so `pipe-mutative-pace` waits as long as GitHub asked rather than as long as we guessed. 11 tests. Without this, the coalesce and pace packs had nothing to act on.
- [x] khf-wp#2 answered from the code (no REST routes, no WooCommerce, a CAS sliding-window limiter already proven under load, and no read gate at all), and dhaupin/khf-wp#3 opened against a new `staging` branch: `DEPLOY.md` 3.8.1 now says which flows the flood gate covers and which it does not. Docs only, because a read gate is a wave with a battery and a control leg, and that repo's agent is the one who runs those.
- [x] Read the real integrator (`dhaupin/khf-wp`) instead of assuming it: no REST routes, no WooCommerce, and a limiter that is a CAS sliding window proven under load. `labs/field-report.md` records what that changed: the WordPress runbook's WooCommerce table is now conditional, the unconditional class table is the one every site has, there is a section on not replacing a limiter that is already sound, and the real gap (no read gate) is proposed on dhaupin/khf-wp#2.
- [x] `ReceiptLog` in `ports/php/examples/throttle.php`: the refusal log, written by the caller rather than by `after()`, and only for refusals. It is the evidence a spike is explained with, and it costs no write when nothing was refused.
- [x] The pack surface gate (`src/surface.mjs`, `spec/pack-surface.md`, `test/surface.test.mjs`): a pack may import the decision and refusal vocabularies and nothing else. Enforced before the import in `loadPack`, before the spawn in `runWorker`, and reported by `lintPacks`. The authoring guide had been teaching `import { decision } from 'pipestruct'`, which is the frame itself; that is now `pipestruct/contract`, and the root entry is refused with the two subpaths named.
- [x] Runbooks in `docs/guides/`: Node, Python, PHP, and WordPress. The WordPress page carries the route classes a WooCommerce site needs (page views, cart fragments, Store API cart, checkout, heartbeat, login, search) and the rule that browsing and the cart never share a counter. The front page's placeholder usage block is replaced with commands that actually run.
- [x] The throttle over real HTTP: `ports/php/bin/serve.php` and `test/php-http.test.mjs`, which starts the server with four workers, fires five simultaneous requests for one key and asserts the work ran once, then checks a 429 with `Retry-After`, two route classes over one ledger, and a corrupt ledger refusing rather than counting from zero.
- [x] A bounded wait (`waitMs`, 120ms) for a request that arrives while the same key is in flight, so a spike gets answers instead of 429s. Bounded by policy, never by the upstream.
- [x] More than one subject per request (`before()` takes a list), so a session window and an address window both apply and the strictest wins.
- [x] Filed a scoping issue on `khf-wp` (dhaupin/khf-wp#2): which routes the ticket flow calls, which cart flavour is in use, and what a refusal should look like. The issue asks for the route list rather than assuming it, because the class table is only as good as the routes it names.
- [ ] A WordPress-shaped adapter, once `khf-wp` wants one: the three calls wrapped around a REST route, with `Retry-After` on a drop and a cached page on a degrade. Deliberately not here yet, because the shape belongs to the plugin and the engine should ship the contract, not the route.
- [x] A real foreign pack behind the wire: `packs/public/pipe-python-rules` is the shipped instance, with its language behind the worker boundary. A `crates` port waits for a need; `labs/dialects.md` argues the two are different products: a port reimplements the engine and is proven by parity, a foreign pack keeps its language behind the worker boundary and needs a typed wire contract.
- [ ] A per-pack choice in the manifest, `isolation: inline | process`, so the operator's decision lives where the pack is declared.

## P16 - a quota that survives the restart, and a case a port can run

Two gaps, both found by asking what a second process or a second implementation would actually see.

- [x] `src/ledger.mjs`: `createFileLedger` and `createLedgerBudget`. The budget was a closure over a number, so a restart refunded the whole quota and crashing was the cheapest way to buy calls. A ledger that cannot be read refuses as `ledger_corrupt` instead of starting at zero, a spend is written before it is counted (`ledger_unwritable`), and the write is a temp file and a rename so a crash mid-write leaves the previous count.
- [x] `pipestruct run --ledger <file>`, and a test that spends the quota in one process and finds it gone in the next. The traveler label is still per-process; the spend is not, and the SPEC's gap table now says exactly that.
- [x] `src/table.mjs`: `packFromTable`, so a conformance case can name its pack as data. A case that names a JavaScript module can only be run by an engine that imports JavaScript, which made the suite a test of this implementation rather than of the contract. Matching is equality on primitives, a rule carries exactly one of `then` or `refuse`, and an unmatched event answers `HELD`/`forward` with `no rule matched`.
- [x] `spec/conformance/cases/table-pack-is-language-neutral.json` pins the merge flush order the other cases left implicit: four events, six receipts, and the two coalesced forwards arrive last.
- [x] The port: `ports/python/` runs every table case, and `test/port.test.mjs` holds it to receipt parity with this engine. The cases it cannot run name a JavaScript pack, and it reports those as skipped rather than passing them.
- [x] `src/traveler.mjs`: a traveler document (`traveler: 1`) with the registry inside it, so a receipt names the same tenant in the next process. A revoked document refuses at load.
- [x] `docs/reference/worked-example.md`: a real run of `pipe-write-coalesce`, so the worked example is not a markdown format.
- [x] Revocation that reaches a running process: `watchTraveler` guards every decision against the document, so a revoked or narrowed document stops the run at the next event. Bounded by the guard's interval, which is stated rather than implied.
- [ ] `stop(id)` that reaches other processes: a local stop does not edit the document, so a second process keeps its handle until the file says so.
- [ ] The port's second half: mashes, hooks, the worker boundary and the fabric. The contract travels; the product does not yet.
- [x] A WordPress 6.x sandbox on SQLite, installed under `/workspace/wp` (never `/tmp`), which turned khf-wp's live legs from SKIP into evidence: `200 200 429`, `Retry-After: 59`, wp-login still 200 while enforcing. The first run found three harness bugs and then a real one (`fm_rate_ip()` collapsed every visitor onto the proxy, khf-wp#5). Nothing about that was visible from the code or from stubs.
- [x] The gate end to end (`connectors/github-rest/gate.js`): forty logical operations become twenty calls, eleven of them named as superseded rather than dropped, and a `403` with `retry-after: 42` becomes seventeen deferrals carrying exactly forty-two seconds. The classifier grew the merge key it was missing, and the label endpoints got their real semantics (add is a union, replace is last-set-wins, and they do not share a key).
- [x] The classifier became an engine (`src/classify.mjs`) with providers as data (`classifiers/github-rest.mjs`, `classifiers/stripe.mjs`), because the four classes are a theory of write identity rather than a GitHub fact: read has none, serial makes a fresh one, coalescible and squashable take one per key, and services differ only in who names the write (route, client, payload). Stripe is the proof: `POST` is create on one route and update on another, and its idempotency key makes an artifact retry-safe without merging it.

Roadmap: `labs/plan.md`. Marketing lanes: `labs/prd-marketing.md`.
- [x] A week is 34 blocks of five hours (`scripts/soak.mjs`): the gate is a scheduler, and a scheduler's defects show up on the two-hundredth block, not in a burst. The soak replays a seeded burst against a virtual clock with a transport that refuses every seventh call, and checks the invariants every block: every operation accounted for (a call, a read, or named as superseded), no merged call without a key, deferrals that outlive the wait they were given, a deferral that outlives its block, a call past the forge's hourly ceiling, and retained state that grows with keys rather than with operations. One week is 1,360 operations to 812 calls, 402 reads and 89 superseded, with 116 deferrals and 12 retained keys. It runs in CI.
- [x] A budget has an owner (`src/budget.mjs`, `classifier.subject`): a limit is counted against a subject - a token, a channel, an account, an address - and the classifier names the kind while the caller supplies the credential, so the engine never derives a secret. `createSubjectBudgets` keeps one row per subject, defers instead of dropping when a row is full, and refuses at the table cap rather than evicting a row, because forgetting a subject's spend is how a limit stops being a limit. The soak runs three tokens through a week of five-hour windows and asserts every row resets at its boundary and never overspends. `test/subject-budget.test.mjs`, 11 cases.
- [x] The nine stages bite at the point of action (`src/stages.mjs`, `src/harness.mjs`): the permission matrix was a declaration, and a step could still reach the traveler it was built with and dial from an `after`. A step is now handed a narrowed traveler whose `assert` refuses a permission the stage does not grant (`stage_refused`, naming the phase's duty) and whose `may` answers the matrix first. `runPipe` takes a `stage`: a pipe is a request, so a `ci` or `publish` stage is refused by name, `request/after` is refused outright, and `request/before` and `request/during` are where the gate lives. Four cases in `test/stages.test.mjs` prove the narrowing and the placement.
- [ ] **Promote with a merge commit, never a squash.** `staging-ff-sync` keeps `staging` a fast-forward mirror of `main`, and a squash promotion leaves `staging` un-FF-able (the branch rule then refuses the repair push). The 0.2.0 promotion was squashed, so the next promotion must be `gh pr merge --merge` to restore the FF relationship.

## 0.3.0 - the agent surface (2026-12-19)
- [x] `rule.weight`: a call's cost in the subject's units; sums only declared weights; `sendPlan` spends it; soak pins 238/216/219.
- [x] `rule.abort`: a superseded coalescible write becomes a cancellation the caller must perform. The shipped `openai-agents` provider demonstrates it on a chat completion that names its conversation, and `rule.when` lets the same route keep the unnamed case serial.
- [x] `agents/pipestruct-gatekeeper.md`, `src/agent.mjs`, `schemas/agent.json`, `spec/agent-tools.json`: the boilerplate agent definition, closed front matter, gate block, `pipestruct agent` verb.
- [x] The definition is enforced: `budgetsFor`, `assertStageAllowed`, `assertProvider`, `runPipe({ agent })`.
- [x] `classifiers/openai.mjs`: the third provider, and the one that is not a forge.
- [x] `labs/agent-surface.md`: the design note, both proposals now shipped.
- [x] A spend is an increment: `budget.spend(-1000)` in a pack's `decide` refunded the quota (a budget of two forwarded six events), and against a file ledger it wrote `spent: -50` or `spent: 0.5`, which the next read refuses as `ledger_corrupt` for good. Now `bad_spend` in `src/levers.mjs`, `src/ledger.mjs`, `src/budget.mjs` and both ports, checked before anything is written, and the ledger's temp path carries the pid and a random suffix so two runs sharing a ledger cannot tear each other's write.
- [x] A decision is a decision at every door: the boundary checked the verdict and the action only, so a raw object carried no reason into the receipt (found by `audit`, after the run said ok), a mash filled the gap with `"pipe: "`, and a member with an unknown action was outranked into silence and the event forwarded. `assertDecision` in `src/contract.mjs` now owns the shape for the harness, the worker (`worker_protocol`) and the mash, and refuses `bad_decision` for a missing reason, a non-string key or a merge mode that is not `coalesce` or `squash`.
- [x] A take is an increment too: `services/token-bucket` `take(-100)` left a capacity-2 bucket holding 102 tokens, and the next 102 calls went out at once. Now `bad_spend`, and the bucket refuses a capacity or refill that is not a pace (`bad_event`), keeping zero as the closed-bucket case the pace tests rely on.
- [x] The npm tarball was checked the way a consumer meets it: packed, installed into a scratch app, every documented subpath imported, the bin run, and `stage publish before`, `core` and `layers` run from inside the installed copy. It found one thing: `pipestruct/src/worker-child` hung the importer forever, because the wildcard exposed a program as a module. Blocked, and a test now imports every module the wildcard exposes in one child so a hang names itself.
- [x] Hooks were handed a writable decision and a writable outcome, so `may: [observe]` was a promise the frame did not keep: an `afterDecide` hook could drop an event the pack forwarded, retarget a coalesce into a squash through `extra.mergeMode`, and an `afterForward` hook could name a rendering that never ran. Deep-frozen at the boundary, refused as `hook_failed` when a module hook tries to write. The lesson: #18 froze the object that was in front of it; the family is "every object extension code is handed", and the remaining one is the refusal at `onRefusal`, now frozen too.
- [x] The traveler guard stamped before it read, so one corrupt read refused once and then never checked again: revocation by edit became revocation that never arrives, on a run that kept its old grant. Stamp moved after the comparison, and it now carries ctime and inode so a same-size rename-replace is visible. Same family as the rest of this pass: the check ran, the failure was recorded, and the state that made it fail was consumed as if it had passed.
- [x] A ledger shared by two runs spent the quota once per process: the count was read at construction and each process wrote its own `spent + n`, so ten jobs holding `--budget 100` made a thousand calls. Now a lock around a re-read inside `spend`, `ledger_busy` when the wait runs out, stale locks broken after five seconds. The first version of the test passed without the fix because the children serialized by startup jitter; a stdin barrier is what makes it a race. A test that cannot fail is not a test.
- [x] A table forwarded every event it had no rule for, with the engine's reason in the receipt: a typo became a permit, silently. `fallback` is required now and refused as `bad_manifest` when absent, in all three engines, with a conformance case that pins it. The JS runner had to resolve the pack inside the refused path for that case to exist at all.
- [x] The Python port had no hooks, so the extension surface was a claim about one language and a pack ported to Python lost its hooks without a word. `hooks.py` mirrors the engine: four points, two capabilities, capacity and duplicate checks, return value is `hook_rewrite`, and the context is read-only so a write is `hook_failed`. `test/port.test.mjs` runs the same hooks in both and compares observations and receipts.
- [x] A receipt reported a call that never happened: `actionOf` read plans only, so a run that deferred every forward on the budget still recorded `meta.action: forward`. A settled `deferred: true` counts as a `defer` now, and both directions are pinned in `test/records.test.mjs`.
- [x] A malformed traveler/registry document crashed instead of refusing: a null `permissions`/`objects`/`includes`/`required`/`fields`/`groups` hit a `for...of` and left a bare `TypeError`. Now `schema_violation` by name in every one of those places, and `"groups": null` in a document is malformed rather than empty.
- [x] A mash swallowed its members' hook return values: `fn(context)` with the result dropped, so the no-rewrite rule was skipped where composition happens. A member's return is `hook_rewrite` and a member's throw is `hook_failed`, both naming the member. The hook doc's own example returned `count(...)` and is fixed with it.
- [x] A classifier rule that can never fire was silently off: the npm unpublish pattern read `\/ -\r ev\/`, so `\r` made it a carriage return and `DELETE /pkg/-/rev/v` fell to the default with no immutable key. Pattern fixed; the engine refuses any pattern matching a control character now.
- [x] The gate merged across budgets: `oneSubject` existed and was never called, so a coalesce of a token write and an account write charged one row. Wired into both merge paths. And `sendPlan` had no ceiling on a header-derived wait, so a proxy could park a call for centuries; capped at an hour with `retryAfterAsked` kept.
- [x] An `async` hook was refused as "returned a value" (wrong mistake) and its promise was never held, so a throw after an `await` was an unhandled rejection that killed the process. `callHook` now names the promise and disowns it; both runners share it.
- [x] A worker line that parsed to `null`/a number/an array crashed the parent with a TypeError instead of `worker_protocol`. Any foreign executable may speak the wire, so a stray `console.log(null)` was enough. Non-object lines are refused by name now.
- [x] `retry-after` in its HTTP-date form was read as "no throttle". The reader honours the date now (month-named only, past date = 1s), because the standard allows both forms and a forge that sends one meant it.
- [x] A payload JSON cannot carry (a cycle, a `BigInt`) crashed `planWrites` on a named write and reached the transport on a coalescible one. Every payload is serialized at plan time now and refused by name.
- [x] The wire matched answers by position, so a child answering twice per event had its surplus ignored and shifted every later answer. A surplus is `worker_protocol` now. The Python child also crashed with an `AttributeError` on a `null` line; it refuses with `worker_protocol`.
- [x] The Python port's hook runner called an async hook a "returned value" and left the coroutine open (a `RuntimeWarning` at collection). `_call_hook` closes it and names the coroutine; both runners share it.
- [x] A table rule with `refuse: ''` passed the loader (`typeof` accepts it) and crashed the first matching event with a `TypeError`, because `decide` read the empty code as "no refusal". A code is non-empty now, refused at load.
- [x] The mash kept a third copy of the hook loop, written before the promise rule: an `async` member hook was refused as "returned a value" and its rejection became an unhandled one. All three runners share `callHook` now.
- [x] The worker wire and the `virtual` rendering still called `JSON.stringify` bare, so a cycle or a `BigInt` threw a `TypeError` from `runWorker` before the child existed and from a replay's byte count. One `payloadJson` helper refuses `bad_event` at all three doors now.
- [x] `normalize` took the event key as it came, so `key: ""` was a merge group (`??` is not `or`) and two unrelated writes folded into one; the port's `or` read the same key as absent, so the two engines planned differently. A key is a non-empty string or nothing, refused at the door.
- [x] The port's virtual rendering called `json.dumps` bare (a cycle was a `ValueError`) and counted the escaped form of non-ASCII, so one payload recorded 18 bytes there and 13 here - and 13 was code units. Both count UTF-8 bytes of unescaped JSON now, and the port refuses with `bad_event`.
- [x] `fromJSON` checked the trace marker and not the shape, so `{"schema":"trace: 1"}` reached `audit` as a `TypeError` and the CLI exited 70 - an engine bug for the caller's file. `entries` is a list of objects, refused as `trace_missing`, for audit, replay and receipt.
- [x] The pack surface allowed any file named `contract.mjs` outside the pack, because the allowlist was basenames. It compares the engine's resolved paths now, so a neighbour's `contract.mjs` is not the vocabulary.
- [x] The pack surface mask read quotes and comments and not regex literals, so `const q = /['"]/;` blanked the rest of the file and hid every `fetch(` after it; a template's `${}` was blanked as text too. Both are read as code now.
- [x] A tenant table: one credential and one line per installation, installation tokens minted once per burst and refreshed before they expire, a handle that can go in a receipt because the token cannot, and a connector that refuses a token it cannot send as a header.
- [x] A per-token in-flight concurrency cap and jitter beside the bucket (`src/levers.mjs`, `connectors/github-rest/gate.js`), because secondary limits are about concurrency as much as rate: a full row defers with `reason: 'in-flight'`, the slot is released in a `finally`, and the jitter is derived from the call's own id so a replay is identical.
- [x] A keyed response cache with conditional revalidation and single-flight coalescing (`src/cache.mjs`, `sendReads` in `connectors/github-rest/gate.js`): the read path it needed is `sendReads`, a read is the same read when the subject, method and path agree, a cached etag revalidates, a 304 reuses the body and does not spend, and an entry without an etag is not stored.
- [x] Every public options object is checked before a field is read off it (the fourth hardening pass), so a missing argument is a refusal code and never a `TypeError` out of a destructuring pattern. `decision()` and `receipt()` follow the same rule because a pack imports them, `assertRecord` checks payload, meta and every ref for object shape before `Object.keys`, and `lintPacks` refuses a `pack.json` that parses to `null`. `test/doors.test.mjs` holds each door with a call that omits its argument.
- [x] The 0.9.0 tarball is publishable: `npm pack` is 93 files with only the shipped surfaces, a clean consumer install resolves every specifier via `with { type: 'json' }`, runs a shipped pack through `runPipe` and the CLI, and still refuses `pipestruct/src/worker-child`; `npm publish --dry-run` passes the whole `prepublishOnly` and reports `pipestruct@0.9.0`. The fragments that postdated the cut are folded into the 0.9.0 section, the README status and package surfaces are current, and `DEPLOY.md` names the manual-then-tag order.
- [x] 0.9.0 is on npm: published 2026-12-21 by token through the ship lane (93 files, 141.6 kB, shasum `8dd4036a172f30da78fbd6d6e2649b83314a94e9`, `latest`), installed fresh from the registry and exercised by the consumer check, tagged `v0.9.0` at `9fe2d7d`, and released with the same tarball attached.
- [ ] Open: the tag lane's `verify` job demands OIDC provenance (`coreforge verify-release --npm`), which a manual 0.x token publish cannot carry, so the 0.9.0 tag run is red at verify. Fix in coreforge: make provenance optional for a 0.x manual cut. Do not move the release tag; the registry, the served tarball and the GitHub asset are the proof until the fix lands.
- [ ] Open: a `0.0.0-stage` placeholder version sits on the package beside 0.9.0 (not `latest`). Remove it with `npm unpublish pipestruct@0.0.0-stage` if it was not deliberate.
- [x] Packstruct answered the `entry` question: it is still required, and packstruct 1.4.0 adds the `worker` profile so a non-ES entry is the `entry-foreign` warning rather than an import failure. The seven shipped packs pass shallow and deep at 1.4.0 with six modules probed, and `test/packstruct.test.mjs` pins the warning, the required entry and the counts.
- [x] The phone publish lane is a battery leg: `test/ship.test.mjs` drives every named refusal offline, proves the staged `.npmrc` carries the `${NPM_TOKEN}` expansion and never the token, and proves it is unlinked after a failed publish. The lane was also walked end to end from a `git archive` tree (3.0 MB, no `.git`, no `node_modules`): `npm ci`, the whole `prepublishOnly` (573 tests), `npm publish --dry-run` (93 files, `pipestruct@0.9.0`), then `--clean`. `DEPLOY.md` names the Termux prerequisites the gate needs (Node 20+, PHP 8, `python3`).
- [x] The docs say the pack scan is a review gate and the worker wire is the boundary, and `worker: 1` is the default for a pack from outside this repository.
- [x] The scope order is written down in `labs/why.md`, `docs/reference/what-it-is.md` and the settled calls in `AGENTS.md`: throttler, cache and receipt first, the CI runner last.
- [x] A changelog entry is a file in `changelog.d/`, so two PRs cannot conflict in `CHANGELOG.md`; `version:set` folds the fragments into the section it dates and moves the compare link. The probe result is recorded in `.gitattributes`: a merge driver does not cover the server-side merge.
- [ ] Note for this file: it is bookkeeping, edited in the PR that changes a task's state or in the session's bookkeeping PR, not in every fix PR, because it is the one shared append point left.
- [x] The fan-out receipt ships: `pipestruct fanout --action <id> <trace.json>...` writes a `fanout` record over its attempts, with the body naming each trace by hash, `meta.attempts` a positive whole number, and `meta.action` the most severe any attempt reached. The id discipline is the caller's claim; the engine refuses an action with no attempt and an id that is not a simple token, and cannot verify that two traces are the same action.
- [ ] Open: coreforge answered nothing directly (1.9.0 was a site-rig release); the agent schema adopts its `.agents/agents/*.md` shape without waiting.
## 1.0.0 - the stable surface (2026-12-21)
- [x] The fan-out receipt: one named action over its attempts, with the body naming each trace by hash and `meta.action` the most severe any attempt reached.
- [x] `abort` on a shipped provider, and the `when` predicate that lets one route carry two classes: a named chat completion is a coalescible turn with a cancellation, an unnamed one is a serial charge.
- [x] The three Dependabot updates in one tested PR: `actions/checkout` 4 to 7.0.1, `actions/setup-node` 4 to 7.2.0, and the freestruct docs lane 1.5 to 1.6.
- [x] `docs/reference/stable-surface.md`: the public contract 1.0.0 freezes, the samples and internals that are not API, the additive rule for 1.x and the deprecation path for a major.
- [x] The `--events` edge: a directory or a non-JSON file is `bad_event` through `readJsonFile`, not an engine error out of a bare read.
- [x] The version is staged at 1.0.0 in every copy and the changelog fragments are folded into a dated `[1.0.0]` section. **Not tagged.** The first trusted publisher cut is the tag, and this session does not create it.
- [x] 1.0.0 is published: tagged `v1.0.0` at `63fc95d`, the tag run published over OIDC with provenance, the GitHub release carries the same tarball, and npm `latest` is 1.0.0.
- [ ] Open: remove the `0.0.0-stage` placeholder from npm if it was not deliberate.

## 1.0.0 - the docs on-ramp (2026-12-21)
- [x] `docs/start.md`: install, run a shipped pack, read the receipt, write a first pack, and the exit codes. Every command was run against the installed tarball.
- [x] `docs/recipes.md`: eight tasks with the command and the receipt each one printed, from pacing a serial API to a fan-out over two traces.
- [x] `docs/faq.md` and a rebuilt docs home: the first 60 seconds, a path per reader, and the questions a new user asks.
- [x] `README.md` begins with the same 60 seconds, lists the real package surfaces, and stops claiming 0.9.0 as the only version.
- [x] The six shipped packs carry the `README.md` the docs said every pack has, and `packs/README.md` describes them instead of the shell's empty-directory boilerplate.
- [x] `CONTRIBUTING.md` and `SECURITY.md`: the gates, the fragment rule, the private vulnerability channel, and the rules a security fix has to keep.
- [x] `docs/discussions/announcing-v1.0.0.md` is drafted; the index's `live` cell is `staged - not on npm yet` until the tag is cut.
- [x] `assertModuleEntry` (`src/surface.mjs`): a `.js` pack entry under `"type": "commonjs"` is `bad_manifest` with the `.mjs` fix, before the import or the worker spawn. `test/pack-module.test.mjs` holds the six cases, and `lint` reads the same helper so a clean tree cannot name a pack the loader refuses. A package with no `type` is left to Node's syntax detection; the docs teach `.mjs` because it is the portable name.
- [x] coreforge 1.10.2: the shell pin moved from 1.9.0; `DOCS GEMS` compares `docs/_config.yml` with `docs/Gemfile` (in step), `update` ignores `packs/public/.gitkeep`, and the re-rendered lane uses `verify-release --allow auto` plus `--no-bin-probe` (`site.config.js` `release.binProbe: false`). The three shell docs conflicts took the 1.10.0 text; `packs/README.md` stayed this repo's. One order for the docs sidebar: 28 pages and the three shared sources dropped the inert sidebar order field, so `docs/_data/nav.yml` is the only order. `docs-deploy.yml` and `docs/packages.md` were skipped (the repo's lane is `docs.yml`; no `docs.packages`).
- [x] 1.0.0 is published: tagged `v1.0.0` at `63fc95d`, the tag run published over OIDC with provenance, the GitHub release carries the same tarball, and npm `latest` is 1.0.0.

## 1.0.0 - the wall walk (2026-12-21)
- [x] Every CLI verb, the first-run docs, the recipes, the six shipped packs, the nine stages, both ports and the gates, run from a fresh tarball install. The first-run path and seven of the eight recipes matched their printed output.
- [x] The ledger recipe's `--ledger .pipe/budget.json` was `ledger_unwritable` because the lock file's parent did not exist. `createFileLedger` creates the parent on first use, a parent that is a file refuses, and a non-string path is `bad_usage`; `test/ledger.test.mjs` holds the three.
- [x] `createFileLedger` and `createLedgerBudget` were imported from the package root in `docs/reference/runtime.md` and never exported. Both are exported now, and `test/package-surface.test.mjs` parses every root import in the docs and README and refuses a name the entry does not export.
- [x] `docs/reference/stable-surface.md` said the JS ledger was schema 2 with subject and claim keys. It is schema 1, `{ schemaVersion: 1, spent }`; schema 2 is the PHP port.
- [x] The stateless `provision` and `revoke` CLI wrappers are removed. A registry built by one CLI process dies with it, so the pair could never name one instance; the registry API remains for in-process callers and the traveler document is the durable instance. `test/cli-exit.test.mjs` pins the removal.
- [x] The WordPress live leg needs a WordPress install, so it was skipped honestly; the PHP harness, the port conformance and the PHP selftest ran instead.
- [x] The usage and schema pass: a flag with no value is a `bad_usage` refusal in `run`, `core`, `layers` and `receipt`, and a foreign worker command is a non-empty list of strings; a null registry list is `schema_violation`; a table or mash `decide` with no event is `bad_event` in the engine and both ports; a symlinked pack entry is confined at lint; `readJsonFile` and `writeJsonFile` guard the path. `test/cli-exit.test.mjs`, `test/doors.test.mjs`, `test/lint-cli.test.mjs`, `test/fabric.test.mjs`, `test/table.test.mjs`, `test/mash.test.mjs` and `test/port.test.mjs` hold the cases.
- [x] The names and gates pass: a producer and a by are non-empty strings in `receiptFor`, `recipeFor`, `originFor` and `fanoutFor`; a recipe refuses a non-string pack directory, a non-object manifest and a nameless manifest; `loadPacks` names are one directory segment; `assertStageAllowed` and `assertProvider` refuse a malformed hand-built gate while an explicit null still means no constraint; `assertGate` refuses a repeated stage and a zero window. `test/records.test.mjs`, `test/fanout.test.mjs`, `test/surface.test.mjs`, `test/agent-schema.test.mjs` and `test/agent-runtime.test.mjs` hold the cases.

## 1.0.0 - the label, pipe and options pass (2026-12-21)
- [x] A `worker.json` label is a path inside its pack. `readWorkerSpec` joined the label without checking the result, so `../outside.json` handed the child a module beside the pack and a symlink inside could point out. A label that resolves outside is `bad_manifest`, a NUL is refused, a `worker.json` that parses to `null` is refused before the destructuring, and a label that does not exist is left to the child because the child may read an environment name. `test/worker-wire.test.mjs` holds the cases; `spec/worker.md` and `docs/reference/runtime.md` state the boundary.
- [x] A trace names its pipe. `fromJSON` checked the marker and the entries and not the pipe, so a trace with `"pipe": 7` became a receipt whose subject was `"7"` through `String`. A missing, empty or non-string pipe is `trace_missing`, and `receiptFor` and `originFor` read the validated name directly. `test/trace.test.mjs` and `test/records.test.mjs` hold the cases, and `spec/trace.md` records the rule.
- [x] An invalid pack name is not a duplicate id. The lint put `manifest.name` into the duplicate map even when it was not a kebab-case string, so two nameless packs were reported as a duplicate of `null`. Only a valid name enters the map, and an invalid name earns its one refusal. `test/surface.test.mjs` holds the case.
- [x] `budgetsFor` guards its options. A null options object was a destructuring `TypeError`, and a `maxSubjects` of `0` or `"4"` reached the subject table as a `bad_event`. Both are `bad_usage` before a table exists, and `test/agent-runtime.test.mjs` pins the three calls.
- [x] coreforge 1.10.3: the shell pin moved from 1.10.2, the update took `docs/connectors.md` and `docs/shell-cli.md`, and `publish declare` re-rendered the lane from the 1.10.3 declaration. `docs-deploy.yml` and `docs/packages.md` stayed out as before (the repo's lane is `docs.yml`; no `docs.packages`), and `siteChanged` left `test.yml` and `web/src/shared/how.md` as this repo's. `sync:check` and `doctor` are green.
- [x] 1.0.0 is published: tagged `v1.0.0` at `63fc95d`, the tag run published over OIDC with provenance, the GitHub release carries the same tarball, and npm `latest` is 1.0.0.

## 1.0.0 - the fifth hardening pass (2026-12-21)
- [x] A pack cannot replace the budget it is handed. `runPipe` put the real budget object in the decision context, so `budget.spend = () => true` made every forward free; the context now carries a frozen view over the real counter, a write to `spend`, `limit` or the prototype is `bad_spend`, and the in-memory and ledger budgets are frozen too. `test/harness.test.mjs` and `test/levers.test.mjs` hold the cases.
- [x] `classify.subject()` selects with the same rule `classify()` used. It took the first route match and ignored `when`, so a route carrying two operations charged one conversation's channel row to another's account row. `test/classifier-when.test.mjs` pins the two-rule case, and `docs/reference/classifiers.md` records the rule.
- [x] A null options object is a refusal at every documented door, and the rest of the options objects (tenant table, response cache, subject budgets, levers, records, token bucket) follow the same rule. The fourth pass checked the omitted argument and not the null one, so `runWorker(null)`, `createStage(null)`, `createTrace(null)`, `createLedgerBudget(null)`, `provision(null)`, `watchTraveler(null)`, `createRenderings(null)`, `resolveRendering(renderings, name, null)`, `forbiddenIn(null)`, `assertService(null)` and `http.bind(null)` were `TypeError`s. `assertOptions` names the door and refuses `bad_usage`; `test/doors.test.mjs` holds each one.
- [x] A revocation flag that is not a boolean is corrupt. `loadTravelerDocument` refused only `revoked === true`, so `1` or `"true"` loaded a document its author meant to revoke; `travelerDocument` refuses to write one. `test/traveler.test.mjs` holds four non-boolean values and `docs/reference/registry.md` states the rule.
- [x] A malformed `reads` list is `bad_manifest` (`reads: 'GET'` reached `.map`, `reads: [null]` became the method `"NULL"`), an unwritable `fanout` body path is `bad_usage` rather than exit 70, and an unwritable traveler save is a refusal. `test/classify-core.test.mjs`, `test/fanout.test.mjs` and `test/traveler.test.mjs` hold the cases.
- [x] `changelog.d/hardening-budget-subject-doors.md` carries the notes; no 1.0.x tag is created in this pass.

## 1.0.1 - the sixth hardening pass (2026-12-21)
- [x] An observe-only hook cannot stop a pipe. `callHook` rethrew every refusal and the registered `may` list was never passed, so `observe` and `observe + refuse` behaved the same at run time. The registry passes `may` now, an observe-only refusal is `hook_capability`, and `test/hooks.test.mjs` and `test/port.test.mjs` hold both engines.
- [x] `runPipe` checks every collaborator it is handed. A null rendering, a non-function decider or guard, hooks without `run`, a trace without `plan`/`settle`/`toJSON`, a pace without `take`, a malformed traveler, a bad tier and a non-integer `at` are refusals, not `TypeError`s. `test/doors.test.mjs` holds each one.
- [x] A table validates the answer it returns. `key`, `extra` and `extra.mergeMode` are checked at load in the engine and both ports, the ports refuse an empty `refuse` code, and `table-answer-key-is-not-a-string`, `table-answer-merge-mode-is-unknown` and `table-empty-refuse-code-is-refused` are conformance cases.
- [x] PHP asserts the whole decision at the harness door and refuses an empty or non-string event key. `Contract::assertDecision` covers the reason, key and merge mode, and `test/php.test.mjs` holds four raw decisions.
- [x] A fabric schema checks own fields. `hasOwnProperty` replaces `in`, required names must be non-empty strings, and `test/fabric.test.mjs` proves an inherited `toString` or `__proto__` is not a field.
- [x] `changelog.d/hardening-capability-table-collaborators.md` carries the notes; no 1.0.x tag is created in this pass.

## 1.0.1 - the seventh hardening pass (2026-12-21)
- [x] `loadPack` refuses a manifest that is null, nameless or carries a bad hook declaration before the import, and `runWorker` refuses a null manifest as `bad_pack` and checks its timeout, buffer, guard and traveler before the child exists. `test/pack-module.test.mjs` holds both.
- [x] The agent front matter parser builds null-prototype maps, `assertAgent` and `assertGate` read own fields, and an inherited or `__proto__` field is refused rather than accepted. `test/agent-schema.test.mjs` holds the parser and the validator.
- [x] Record keys are own keys, `actionOf` refuses a trace with no entries list or a non-object entry, and `test/records.test.mjs` pins both.
- [x] `travelerDocument`, `initTraveler` and `watchTraveler` name their shapes instead of destructuring them. `test/traveler.test.mjs` holds the five calls.
- [x] The response cache checks its key, entry and loader, and `coalesce`, `squash`, `pace`, `expire`, `deferEvent` and `orderPerKey` check the lists and clocks they are handed. `test/response-cache.test.mjs` and `test/doors.test.mjs` hold the cases.
- [x] `changelog.d/hardening-manifest-agent-records.md` carries the notes; no 1.0.x tag is created in this pass.

## 1.0.1 - the eighth hardening pass (2026-12-21)
- [x] A pack entry that is a symlink out of its directory is `bad_manifest` at load. The lint resolved the real path and the loader imported the link, so a pack could point at a module beside it and the surface scan read the clean link. `confineEntry` compares real paths for the entry and for every import, and `test/surface.test.mjs` holds the escape.
- [x] A pack cannot reach the host process through a bracket. The surface scan refused `process.env` and missed `process["env"]`; any mention of `process` is now a finding, and `test/surface.test.mjs` pins the bracket form.
- [x] A layer scan reads a re-export as an import. `export { readFileSync } from 'node:fs'` and `export * from 'node:child_process'` were invisible to `specifiersIn`, so the layer gate reported a clean tree while the module reached a forbidden host. `test/layers.test.mjs` pins both.
- [x] Options are the fields the caller wrote. `assertOptions` copies own fields, so an inherited `lifecycle`, hook registration, mash id or fabric declaration is not a grant; `runPipe` reads through the same door, `runPackHooks` reads own fields, and `test/doors.test.mjs`, `test/hooks.test.mjs` and `test/fabric.test.mjs` hold the cases.
- [x] A decision key is a non-empty string in the engine and both ports, and a merge must fit its event. A `coalesce` on a `serial` event and a `squash` on a `coalescible` one are `bad_decision` where the decision is made, not during the flush after earlier events settled. `test/harness.test.mjs`, `test/contract.test.mjs` and `test/port.test.mjs` hold it.
- [x] A coalesce falls back to the event id when a write names no key, so the lever and the harness agree on two keyless writes. `test/levers.test.mjs` holds the empty-key refusal and the fallback.
- [x] A classifier reads only `GET` and `HEAD`, and an operation that is a list, a number or a string is `bad_event` instead of a defaulted `GET`; a GitHub path that names a host, a method that is a request line and an etag that splits the request are refused, the base path survives for an Enterprise `/api/v3` base, and the HTTP frame refuses a host header that is not a name or a registry that cannot list. `test/classify-core.test.mjs`, `test/github-connector.test.mjs` and `test/layers.test.mjs` hold the cases.
- [x] A rendering answers synchronously. A promise outcome settled after the run, and a non-object outcome crashed on the receipt; both are `bad_event` in the engine and both ports, and `test/harness.test.mjs` holds the promise case.
- [x] A traveler save validates its path and document, writes through a temporary file and renames; a failed write is a refusal. `test/traveler.test.mjs` holds it.
- [x] The publish lane refuses a 0.x tag. `release.refuseZero` is true in `site.config.js` and the lane is rendered from it, because this tree is past 0.x and a v0 tag would cut a GitHub release for a version the registry never saw. Note for the next session: coreforge 1.10.3 `publish declare` hardcodes `refuseZero: false`; the lane here was rendered through `applyPublishers(..., true)`, so re-running `publish declare` would regress it until coreforge fixes that argument.
- [x] `changelog.d/hardening-own-fields-and-gates.md` carries the notes; no 1.0.x tag is created in this pass.

## 1.0.1 - the ninth hardening pass (2026-12-21, promoted at #80)
- [x] An event, a decision and a pack are read from their own fields. `normalize` copies the event before it checks the id, class, key and payload; `assertDecision` copies the verdict, action, reason, key and merge mode before it validates and returns the checked copy; `loadPack` requires an own id, own hooks table and own exported hook; `runPackHooks` and a mash read an own hook table; a classifier copies the operation, each rule and the subject spec; and a subject budget copies the subject before it stores the kind. `test/harness.test.mjs`, `test/contract.test.mjs`, `test/hooks.test.mjs`, `test/mash.test.mjs`, `test/classify-core.test.mjs` and `test/subject-budget.test.mjs` hold the cases.
- [x] A refusal does not throw while naming what it refused. `show()` formats a BigInt, a Symbol, a cycle or a throwing getter, `PipeRefusal` stores a string detail, and the tenant, agent, record, classifier, fabric, budget, lever, table and payload doors use it. `test/refusals.test.mjs`, `test/tenants.test.mjs`, `test/agent-runtime.test.mjs`, `test/records.test.mjs` and `test/levers.test.mjs` hold the non-printable values.
- [x] An extension return value is inspected inside the guard. A throwing `then` getter on a hook, rendering or stage step is a named refusal, not a stack; a stage step's promise is disowned and refused as `stage_rewrite`. `test/hooks.test.mjs`, `test/harness.test.mjs` and `test/stages.test.mjs` hold the getters.
- [x] A worker child reports a decision JSON cannot carry. `emit` catches the serialization failure, writes a `worker_protocol` refusal and exits 2, so the parent gets a code rather than a dead child with an empty stdout. `test/worker-wire.test.mjs` holds the BigInt decision.
- [x] A stale ledger lock that cannot be unlinked refuses at the deadline. The stale branch no longer continues past the deadline after a failed unlink, and `test/ledger.test.mjs` holds a lock that is a directory.
- [x] Performance: `audit` uses one settled set instead of `settles.some()` per plan, `actionOf` is one pass, the response cache evicts in insertion order at O(1) with a re-set counting as recent, and the synchronous ledger wait parks on `Atomics.wait`. `test/response-cache.test.mjs` holds the refreshed-entry eviction.
- [x] `changelog.d/hardening-own-events-and-error-doors.md` carries the notes; no 1.0.x tag is created in this pass.

## 1.0.1 - the tenth hardening pass (2026-12-21, promoted at #82)
- [x] A table answer, a table rule and a mash member's `appliesTo` are read from own fields. A prototype could supply a fallback, a decision or a rule `when`, and an inherited `appliesTo` could exclude a member from a mash it should have decided. `packFromTable` copies its fallback, every rule and every answer, and `mash` honors `appliesTo` only when the member wrote it. `test/table.test.mjs` and `test/mash.test.mjs` hold the cases.
- [x] A cache key refuses a method or a path it cannot name. `String(Object.create(null))` threw from the key builder, and a Symbol cap threw from the options door. Both are `bad_event` refusals with a printable detail, and `test/response-cache.test.mjs` holds the cases.
- [x] A fabric schema version is a positive whole number. A zero, a fraction or a string became part of the schema name without a check, and an unprintable schema name threw in `validate`. Both are `unknown_schema` refusals now, held by `test/fabric.test.mjs`.
- [x] A pack entry or worker label that cannot be resolved is a refusal. `realpathSync` sat outside the guard in `confineEntry` and `confineLabel`, so a path that existed but could not be resolved escaped as a stack. The resolution is inside the refusal path now.
- [x] `changelog.d/hardening-extension-path-edges.md` carries the notes; no 1.0.x tag is created in this pass.

## 1.0.1 - the eleventh hardening pass (2026-12-21, promoted at #84)
- [x] A typed array in an event is a refusal, not a `TypeError` from `Object.freeze`. `deepFreeze` names it as `bad_event`, because a payload is a JSON value and JSON has no typed array, and `test/harness.test.mjs` holds the case.
- [x] A table refusal reason is a non-empty string. A reason that was an object with no prototype reached the refusal detail through template interpolation and threw from the error path, so the table refuses the rule as `bad_manifest` when it is built. `test/table.test.mjs` holds the empty, unprintable and numeric reasons.
- [x] A JSON file read is bounded. `readJsonFile` refuses a file over 64 MiB by default with the verb's own code and accepts a positive whole `maxBytes` for another bound. `test/refusals.test.mjs` holds the limit, the zero and the Symbol.
- [x] `changelog.d/hardening-json-payload-doors.md` carries the notes; no 1.0.x tag is created in this pass.

## 1.0.1 - the twelfth hardening pass (2026-12-21, promoted at #86)
- [x] An event payload is frozen all the way down. The recursive walk stopped at a fixed depth, so a value nested deeper than sixteen stayed writable after the record named it. The walk is iterative, has no depth cut, and `test/harness.test.mjs` proves a value forty levels down is frozen.
- [x] A nested value that cannot be read during the freeze is a refusal. A getter on a nested payload property escaped as its own error, so the read is guarded and refuses `bad_event` with a printable detail. `test/harness.test.mjs` holds the throwing getter.
- [x] `changelog.d/hardening-deep-freeze.md` carries the notes; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirteenth hardening pass (2026-12-21, promoted at #88)
- [x] A JSON file read accepts a regular file only. A FIFO blocked the read forever and `/dev/zero` streamed without end, because the size check only ran when the path was a file. `readJsonFile` refuses any other path with the verb's own code, and `test/refusals.test.mjs` holds the device case.
- [x] `changelog.d/hardening-regular-file-read.md` carries the notes; no 1.0.x tag is created in this pass.

## 1.0.1 - the fourteenth hardening pass (2026-12-21, promoted at #90)
- [x] The Python read-only view is iterative, so a deep payload cannot exhaust the interpreter stack, and it keeps one proxy for a shared value. `test/port.test.mjs` walks two thousand levels.
- [x] A value that names itself is refused as `bad_event`, because JSON has no cycle, and the same test holds the refusal.
- [x] A worker traveler permissions is a list of non-empty names. A string or a bad entry was spread into the init and refused by the child as `worker_role`, so the parent refuses `unknown_traveler` before the process exists. `test/pack-module.test.mjs` holds the shapes.
- [x] `changelog.d/hardening-readonly-and-traveler.md` carries the notes; no 1.0.x tag is created in this pass.

## 1.0.1 - the fifteenth hardening pass (2026-12-21, promoted at #92)
- [x] A JSON file read is bounded by the bytes it reads, not by the size the stat reported. A file that grew between the stat and the read was read in full; a `/proc` file reports zero and carries content. The read opens the descriptor, checks that descriptor, and stops one byte past `maxBytes`, with `O_NONBLOCK` so a FIFO that replaced a regular file cannot park the open. `test/refusals.test.mjs` holds the zero-size case.
- [x] `changelog.d/hardening-bounded-read.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the sixteenth hardening pass (2026-12-21, promoted at #94)
- [x] The traveler document, the ledger count and a worker spec go through `readJsonFile`, so a FIFO or a device named as any of them is a refusal before a grant, a quota or a command is read. The three tests hold the `/dev/zero` case.
- [x] `changelog.d/hardening-json-read-doors.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the seventeenth hardening pass (2026-12-21, promoted at #96)
- [x] A response cache key refuses a subject with no value. `subjectKey` returns `null` there, and the cache serialized it, so every caller that omitted a value shared one row. `sendReads` refused it already; the cache now refuses it at its own door.
- [x] `changelog.d/hardening-cache-null-subject.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the eighteenth hardening pass (2026-12-21, promoted at #98)
- [x] A bounded text read backs an agent definition, a pack source scan and the package.json lookup that decides a module type. `readTextFile` shares the descriptor read with `readJsonFile`, the surface scan records a non-regular entry as unreadable instead of blocking, and `lintPacks` reads a manifest through the JSON door.
- [x] `changelog.d/hardening-text-reads.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the nineteenth hardening pass (2026-12-21, promoted at #100)
- [x] A thrown value with no string form is named through `errorText` instead of crashing the refusal path. A stage step, hook, rendering, deep freeze, traveler save, tenant mint, worker import or lint read that throws a `Symbol`, a null-prototype object or a getter that throws is now its named refusal.
- [x] `changelog.d/hardening-error-text.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the twentieth hardening pass (2026-12-21, promoted at #102)
- [x] The throttle reader cannot throw on a response it cannot read. A `Symbol` status, a throwing `status` or `headers` getter, or an unreadable clock is `null`, and the header table has a null prototype so a `__proto__` header cannot hide the one that matters.
- [x] `changelog.d/hardening-throttle-reader.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the twenty-first hardening pass (2026-12-21, promoted at #104)
- [x] `run --trace` checks an existing path as a regular writable file, so a FIFO or device is refused before the run instead of blocking or failing after the events were decided.
- [x] The trace section says six properties, matching the six it lists.
- [x] `changelog.d/hardening-trace-path.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the twenty-second hardening pass (2026-12-21, promoted at #108)
- [x] A receipt `meta.action` is validated against the five severities, matching `schemas/record.json`.
- [x] A trace entry must be a plan or a settle, and a plan action must be in the same vocabulary; `fromJSON` and `actionOf` both refuse the alternatives.
- [x] `changelog.d/hardening-record-action.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the twenty-third hardening pass (2026-12-21, promoted at #110)
- [x] `registry.get` names an unknown id through `show`, so a null-prototype object is `revoked` and not a `TypeError` on the error path.
- [x] `changelog.d/hardening-registry-id.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the twenty-fourth hardening pass (2026-12-21, promoted at #112)
- [x] `payloadJson` refuses a function, a `Symbol`, and a `toJSON` that returns nothing instead of returning `undefined` to the wire or a byte count.
- [x] `changelog.d/hardening-payload-undefined.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the twenty-fifth hardening pass (2026-12-21, promoted at #114)
- [x] `planWrites`, `sendPlan`, `sendReads`, `scanSurface` and `assertSurface` take `assertOptions`, and `planWrites` refuses a classifier with no `classify()`.
- [x] `assertSurface` forwards its `limit`, so a scan that stops with a queue is a refusal.
- [x] Spend, bucket, HTTP port, connector interval and trace marker refusals name a value through `show`, so a `Symbol` is not a `TypeError`.
- [x] `changelog.d/hardening-options-show.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the twenty-sixth hardening pass (2026-12-21, promoted at #116)
- [x] `githubRest.build` and `githubRest.send` take `assertOptions`, name the base through `show`, and refuse a method that is not a string before upper-casing it.
- [x] `normalize` names a non-object event through `show`, so an array carrying a `Symbol` is `bad_event` and not a `TypeError`.
- [x] `changelog.d/hardening-connector-options.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the twenty-seventh hardening pass (2026-12-21, promoted at #118)
- [x] `fromJSON` checks a plan key and a plan seq, so `audit` compares a string and a whole number rather than a `Symbol`.
- [x] `changelog.d/hardening-trace-plan-fields.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the twenty-eighth hardening pass (2026-12-21, promoted at #120)
- [x] `sendPlan` and `sendReads` check the clock, the max age and the backoff before a transport is called.
- [x] `subjectRow` names a kind it cannot print through `show`.
- [x] `changelog.d/hardening-connector-clock.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the twenty-ninth hardening pass (2026-12-21, promoted at #122)
- [x] A cached response status is a whole number from 100 to 599 and its clock is finite.
- [x] `sendReads` refuses a custom cache key that is not a non-empty string.
- [x] `changelog.d/hardening-cache-entry.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirtieth hardening pass (2026-12-21, promoted at #124)
- [x] `stageName` prints each part, so `assertStage` refuses an unprintable lifecycle or phase.
- [x] `assertRendering` and `assertStageAllowed` name a rendering, an agent and a declared stage through `show`.
- [x] `changelog.d/hardening-stage-names.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirty-first hardening pass (2026-12-21, promoted at #126)
- [x] Python and PHP render a refusal detail through `show` instead of interpolating it.
- [x] A non-hashable Python refusal code is `unregistered_code`, the same as PHP.
- [x] `changelog.d/hardening-port-refusals.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirty-second hardening pass (2026-12-21, promoted at #128)
- [x] `PipeRefusal` renders an unregistered code through `show` instead of interpolating it.
- [x] `test/refusals.test.mjs` holds a `Symbol` and a `BigInt` code.
- [x] `changelog.d/hardening-refusal-code.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirty-third hardening pass (2026-12-21, promoted at #130)
- [x] `budgetsFor` and `assertProvider` render an agent or classifier name through `show`.
- [x] `test/agent-runtime.test.mjs` holds an unprintable agent name and classifier id.
- [x] `changelog.d/hardening-agent-names.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirty-fourth hardening pass (2026-12-21, promoted at #132)
- [x] `verbTable` wraps every verb so a non-object argument is `bad_usage`.
- [x] `test/verbs.test.mjs` drives every verb with four bad argument shapes.
- [x] `changelog.d/hardening-verb-options.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirty-fifth hardening pass (2026-12-21, promoted at #134)
- [x] `createHooks().register` renders a capability through `show`.
- [x] `test/hooks.test.mjs` holds a `Symbol` capability.
- [x] `changelog.d/hardening-hook-capability.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirty-sixth hardening pass (2026-12-21, promoted at #136)
- [x] `loadTravelerDocument` and `travelerDocument` name unprintable fields through `show`.
- [x] `watchTraveler` refuses a clock return that is not a finite number.
- [x] `test/traveler.test.mjs` holds the hostile document and clock cases.
- [x] `changelog.d/hardening-traveler-names.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirty-seventh hardening pass (2026-12-21, promoted at #138)
- [x] `loadPack` names a non-string module id through `show` in `bad_pack`.
- [x] `test/pack-module.test.mjs` loads a `Symbol` id.
- [x] `changelog.d/hardening-pack-id.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirty-eighth hardening pass (2026-12-21, promoted at #140)
- [x] `resolveRendering` checks a rendering name before using it as a property key.
- [x] `test/tiers-renderings.test.mjs` holds a hostile name object.
- [x] `changelog.d/hardening-rendering-name.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the thirty-ninth hardening pass (2026-12-21, promoted at #142)
- [x] `runWorker` names a hostile `ready.id` and `ready.worker` through `show`.
- [x] `worker-child` names a non-string pack id in its fault detail.
- [x] `test/worker.test.mjs` holds the hostile ready id and the `Symbol` fault.
- [x] `changelog.d/hardening-worker-names.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the fortieth hardening pass (2026-12-21, promoted at #144)
- [x] A refusing table rule names a non-string event id through `show`.
- [x] `test/table.test.mjs` refuses an event whose id is a `Symbol`.
- [x] `changelog.d/hardening-table-event-id.md` carries the note; no 1.0.x tag is created in this pass.

## 1.0.1 - the forty-first hardening pass (2026-12-21, promoted at #146)
- [x] Python and PHP resolve a non-string rendering name as `unknown_rendering`, matching the Node engine.
- [x] `spec/conformance/cases/rendering-name-is-a-string.json` runs in all three engines.
- [x] `changelog.d/hardening-port-rendering-name.md` carries the note; no 1.0.x tag is created in this pass.

## 1.1.0 - the forty-second hardening pass (2026-12-21, promoted at #148)
- [x] A squash names a non-string key through `show` instead of interpolating it.
- [x] `test/levers.test.mjs` squashes an event whose key is a `Symbol`.
- [x] `changelog.d/hardening-squash-key-name.md` carries the note; no 1.0.x tag is created in this pass.

## 1.1.0 - the forty-third hardening pass (2026-12-21, promoted at #150)
- [x] `explain()` names a non-string classifier key through `show`.
- [x] `test/classify-core.test.mjs` explains a rule whose key is a `Symbol`.
- [x] `changelog.d/hardening-explain-key-name.md` carries the note; no 1.0.x tag is created in this pass.

## 1.1.0 - the forty-fourth hardening pass (2026-12-21, promoted at #152)
- [x] A classifier rule with a non-string class is refused through `show`.
- [x] `test/classify-core.test.mjs` refuses a rule whose class is a `Symbol`.
- [x] `changelog.d/hardening-classifier-class-name.md` carries the note; no tag is created in this pass.

## 1.1.0 - the forty-fifth hardening pass (2026-12-21, promoted at #154)
- [x] Agent tool, stage and permission-mode refusals name the value through `show`.
- [x] `test/agent-schema.test.mjs` refuses a `Symbol` in each vocabulary.
- [x] `changelog.d/hardening-agent-vocabulary-name.md` carries the note; no tag is created in this pass.

## 1.1.0 - the forty-sixth hardening pass (2026-12-21, promoted at #156)
- [x] A rendering refusal names a non-string rendering name through `show`.
- [x] `test/doors.test.mjs` runs a rendering whose name is a `Symbol`.
- [x] `changelog.d/hardening-rendering-name-refusal.md` carries the note; no tag is created in this pass.

## 1.1.0 - the forty-seventh hardening pass (2026-12-21, promoted at #158)
- [x] `traveler.assert` names a non-string permission or object through `show`.
- [x] `test/fabric.test.mjs` refuses a `Symbol` permission and object name.
- [x] `changelog.d/hardening-traveler-assert-name.md` carries the note; no tag is created in this pass.

## 1.1.0 - the forty-eighth hardening pass (2026-12-21, promoted at #160)
- [x] `expire` refuses a queue entry whose `expiresAt` is not a whole number.
- [x] `test/doors.test.mjs` refuses a missing deadline and a `Symbol` deadline.
- [x] `changelog.d/hardening-expire-deadline.md` carries the note; no tag is created in this pass.

## 1.1.0 - the forty-ninth hardening pass (2026-12-21, promoted at #162)
- [x] A foreign pack with a non-object or nameless `pack.json` is `bad_manifest`, not a `TypeError`.
- [x] `test/worker-wire.test.mjs` covers both shapes and asserts the refusal is not an engine error.
- [x] `changelog.d/hardening-foreign-manifest.md` carries the note; no tag is created in this pass.

## 1.1.0 - the fiftieth hardening pass (2026-12-21, promoted at #164)
- [x] `orderPerKey` refuses an event whose `seq` is not a whole number instead of reporting it ordered.
- [x] `test/doors.test.mjs` refuses a missing `seq` and a `Symbol` `seq`.
- [x] `changelog.d/hardening-order-seq.md` carries the note; no tag is created in this pass.

## 1.1.0 - the fifty-first hardening pass (2026-12-21, promoted at #166)
- [x] `audit` requires consumer, capability and budget for a forward, not consumer alone.
- [x] `test/attribution.test.mjs` covers a consumer-only attribution; the trace guard carries the full shape.
- [x] `changelog.d/hardening-audit-attribution.md` carries the note; no tag is created in this pass.

## 1.1.0 - the fifty-second hardening pass (2026-12-21, promoted at #168)
- [x] `planWrites` groups a keyless coalescible write by its id, so two calls never share `call:null` or each other's sources.
- [x] `test/gate-conformance.test.mjs` proves `call:a` and `call:b` with their own `from` lists.
- [x] `changelog.d/hardening-keyless-coalesce.md` carries the note; no tag is created in this pass.

## 1.1.0 - the fifty-third hardening pass (2026-12-21, promoted at #170)
- [x] `replay` validates a foreign `pack.json` through the same `manifestName` helper as `run`, so `null` is `bad_manifest` rather than a `TypeError`.
- [x] `test/worker-wire.test.mjs` replays `null` and `{}` manifests and asserts no stack.
- [x] `changelog.d/hardening-replay-manifest.md` carries the note; no tag is created in this pass.

## 1.1.0 - the fifty-fourth hardening pass (2026-12-21, promoted at #172)
- [x] `planWrites` refuses a classifier class outside the four operation classes instead of letting the operation vanish.
- [x] `test/gate-conformance.test.mjs` covers `undefined` and an invented class.
- [x] `changelog.d/hardening-plan-class.md` carries the note; no tag is created in this pass.

## 1.1.0 - the fifty-fifth hardening pass (2026-12-21, promoted at #174)
- [x] `runPipe` refuses a dialing rendering in `request/before` before the first event, so the before phase cannot act.
- [x] The stage's narrowed traveler is the pipe's traveler even when the caller passes one.
- [x] `test/stages.test.mjs` proves the rendering is not called and attribution names the stage traveler.
- [x] `changelog.d/hardening-stage-dial.md` carries the note; no tag is created in this pass.

## 1.1.0 - the fifty-sixth hardening pass (2026-12-21, promoted at #176)
- [x] A declared key no longer resets a serial rule's weight to 1; the price and `weighed` survive.
- [x] `test/weight.test.mjs` covers a serial rule with `weight: 5` and a declared key.
- [x] `changelog.d/hardening-declared-weight.md` carries the note; no tag is created in this pass.

## 1.1.0 - the fifty-seventh hardening pass (2026-12-21, promoted at #178)
- [x] `fabric.load` is atomic: a refused document restores the objects, groups and schemas it had before the call.
- [x] `test/fabric.test.mjs` proves a good group before a refused one is rolled back.
- [x] `changelog.d/hardening-fabric-atomic.md` carries the note; no tag is created in this pass.

## 1.1.0 - the fifty-eighth hardening pass (2026-12-21, promoted at #180)
- [x] A pack hook table that cannot be read is `hook_capability`; a point read that throws is `hook_failed`.
- [x] `test/hooks.test.mjs` covers a throwing `hooks` getter.
- [x] `changelog.d/hardening-hook-table.md` carries the note; no tag is created in this pass.

## 1.1.0 - the fifty-ninth hardening pass (2026-12-21, promoted at #182)
- [x] A pack entry whose fields cannot be read is `bad_pack`; a throwing hook export is `hook_capability`.
- [x] A pack entry that fails to import is `bad_pack`, not exit 70.
- [x] `test/pack-module.test.mjs` covers throwing getters and a syntax error.
- [x] `changelog.d/hardening-pack-loader.md` carries the note; no tag is created in this pass.

## 1.1.0 - the sixtieth hardening pass (2026-12-21, promoted at #184)
- [x] `writeBytesFile` refuses a FIFO or a device with `bad_usage` instead of parking on it, and writes a regular file in a loop.
- [x] `test/doors.test.mjs` covers a FIFO in a child with a timeout and a regular round-trip.
- [x] `docs/reference/pipe-contract.md` records the output-path rule.
- [x] `changelog.d/hardening-output-fifo.md` carries the note; no tag is created in this pass.

## 1.1.0 - the sixty-first hardening pass (2026-12-21, promoted at #186)
- [x] `createInFlight` caps its subject table with `maxSubjects` and refuses a new row as `budget_exhausted` instead of growing without bound.
- [x] The handle is frozen, and `test/in-flight.test.mjs` proves the cap and the release.
- [x] `docs/reference/classifiers.md` records the fifth tooth.
- [x] `changelog.d/hardening-in-flight-cap.md` carries the note; no tag is created in this pass.

## 1.1.0 - the sixty-second hardening pass (2026-12-21, promoted at #188)
- [x] The response cache refuses an etag carrying a control character at storage, and `withConditional` refuses it again before the wire, because a custom cache is a second door.
- [x] The rule is one exported `UNSENDABLE` expression shared with the connector, rather than a second copy.
- [x] `test/response-cache.test.mjs` covers storage, a response, and a custom cache.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the rule.
- [x] `changelog.d/hardening-cache-etag.md` carries the note; no tag is created in this pass.

## 1.1.0 - the sixty-third hardening pass (2026-12-21, promoted at #190)
- [x] The pack loader validates one read of `entry.hooks` and returns that copy, so a stateful getter cannot throw or change after the gate.
- [x] `test/pack-module.test.mjs` loads a pack whose hook getter throws on its second read.
- [x] `docs/reference/writing-a-pack.md` and `docs/reference/pipe-contract.md` record the rule.
- [x] `changelog.d/hardening-pack-hook-read.md` carries the note; no tag is created in this pass.

## 1.1.0 - the sixty-fourth hardening pass (2026-12-21, promoted at #192)
- [x] `packHooks` returns the validated hook copy, and a mash copies each member's `id`, `decide`, `appliesTo` and hooks once; a throwing field is `bad_mash`.
- [x] The marshalling of inherited fields is unchanged: an inherited `appliesTo` is still ignored.
- [x] `test/mash.test.mjs` covers a stateful hook getter and throwing member fields.
- [x] `docs/reference/hooks.md` and `docs/reference/pipe-contract.md` record the rule.
- [x] `changelog.d/hardening-mash-member-read.md` carries the note; no tag is created in this pass.

## 1.1.0 - the sixty-fifth hardening pass (2026-12-21, promoted at #194)
- [x] A plan without a whole-number `seq` is `trace_missing`; audit property 6 previously skipped it and reported the trace as ordered.
- [x] `test/trace.test.mjs` covers a keyed plan with no sequence through `fromJSON` and `audit`; trace fixtures now carry the sequence the spec already required.
- [x] `docs/reference/pipe-contract.md` and `spec/trace.md` state that the sequence is required.
- [x] `changelog.d/hardening-trace-seq.md` carries the note; no tag is created in this pass.

## 1.1.0 - the sixty-sixth hardening pass (2026-12-21, promoted at #196)
- [x] A keyless plan is skipped by audit's per-key last-write-wins and ordering properties instead of being grouped under `undefined`.
- [x] `test/trace.test.mjs` audits two keyless plans with descending sequence and expects no false ordering finding.
- [x] `docs/reference/pipe-contract.md` and `spec/trace.md` record the keyless rule.
- [x] `changelog.d/hardening-trace-keyless.md` carries the note; no tag is created in this pass.

## 1.1.0 - the sixty-seventh hardening pass (2026-12-21, promoted at #198)
- [x] A legal `defer` plan is exempt from audit property 1, because it is queued rather than effected.
- [x] `test/harness.test.mjs` runs a pack deferral, asserts no settle, and asserts the audit passes.
- [x] `docs/reference/pipe-contract.md` and `spec/trace.md` record the deferral exemption.
- [x] `changelog.d/hardening-audit-defer.md` carries the note; no tag is created in this pass.

## 1.1.0 - the sixty-eighth hardening pass (2026-12-21, promoted at #200)
- [x] Audit property 2 counts only a write or merge as the final write for a key; a drop, a defer, and a forward that settled as a deferral no longer make an earlier forward stale.
- [x] `test/harness.test.mjs` covers a later drop, a later defer, and a budget-deferred second forward after an earlier forward.
- [x] `docs/reference/pipe-contract.md` and `spec/trace.md` record the last-write rule.
- [x] `changelog.d/hardening-audit-last-write.md` carries the note; no tag is created in this pass.

## 1.1.0 - the sixty-ninth hardening pass (2026-12-21, promoted at #202)
- [x] A pack's own `onRefusal` hook runs in both the JavaScript harness and the Python port, scoped to the pack's run and unable to replace the refusal.
- [x] `test/hooks.test.mjs` declares a failing pack `onRefusal`, asserts it sees the refusal, and asserts the original refusal survives.
- [x] `docs/reference/hooks.md` and `docs/reference/writing-a-pack.md` record that all four points, including `onRefusal`, are available to a pack.
- [x] `changelog.d/hardening-pack-on-refusal.md` carries the note; no tag is created in this pass.

## 1.1.0 - the seventieth hardening pass (2026-12-21, promoted at #204)
- [x] Both worker doors normalize the event before the wire, so a sandboxed pack and the same pack in process decide on one event.
- [x] `test/worker.test.mjs` passes a string sequence to a pack whose action depends on `seq` and compares the worker receipt with the in-process receipt.
- [x] `spec/worker.md` records the normalized event on the wire.
- [x] `changelog.d/hardening-worker-normalized-event.md` carries the note; no tag is created in this pass.

## 1.1.0 - the seventy-first hardening pass (2026-12-21, promoted at #206)
- [x] `audit` property 1 reports a `settle` with no `plan` as an effect nobody decided, while allowing the synthesized `squash:` flush of a real merge group.
- [x] `test/trace.test.mjs` carries a planned event, its settle, and a second settle with no plan, and asserts the finding.
- [x] `spec/trace.md` and `docs/reference/pipe-contract.md` record the orphan rule and the squash exception.
- [x] `changelog.d/hardening-orphan-settle.md` carries the note; no tag is created in this pass.

## 1.1.0 - the seventy-second hardening pass (2026-12-21, promoted at #207)
- [x] `fromJSON` requires an event name on every entry and a plan class from the four operation classes, so audit cannot skip last-write or ordering by reading a plan with no class.
- [x] `test/trace.test.mjs` refuses a plan with no event, an empty event, no class and an unknown class, and a settle with no event; fanout and record fixtures name events and classes.
- [x] `spec/trace.md` and `docs/reference/pipe-contract.md` record the closed entry shape.
- [x] `changelog.d/hardening-trace-event-class.md` carries the note; no tag is created in this pass.

## 1.1.0 - the seventy-third hardening pass (2026-12-21, promoted at #209)
- [x] `replay` compares the whole decision (action, verdict, reason and key), not only the action, so a changed reason cannot report as deterministic.
- [x] `test/replay.test.mjs` replays an unchanged trace, then changes only the reason and asserts the disagreement.
- [x] `docs/reference/pipe-contract.md` and `docs/reference/runtime.md` record the comparison.
- [x] `changelog.d/hardening-replay-decision.md` carries the note; no tag is created in this pass.

## 1.1.0 - the seventy-fourth hardening pass (2026-12-21, promoted at #211)
- [x] `assertDecision` guards its field copy and its extra copy, so a throwing getter or proxy trap is `bad_decision` instead of an engine error.
- [x] `test/contract.test.mjs` refuses an `ownKeys` trap, a throwing reason getter and an extra whose copy throws.
- [x] `docs/reference/pipe-contract.md` and `docs/reference/writing-a-pack.md` record the readable-decision rule.
- [x] `changelog.d/hardening-decision-read.md` carries the note; no tag is created in this pass.

## 1.1.0 - the seventy-fifth hardening pass (2026-12-21, promoted at #213)
- [x] `sendReads` requires `get` and `set` on a cache as well as `key` and `run`, so a custom cache cannot pass the door and fail with a `TypeError` at the first lookup.
- [x] `test/response-cache.test.mjs` refuses a cache missing `get`, missing `set`, and missing both.
- [x] `docs/reference/classifiers.md` records the four methods the read path calls.
- [x] `changelog.d/hardening-cache-shape.md` carries the note; no tag is created in this pass.

## 1.1.0 - the seventy-sixth hardening pass (2026-12-21, promoted at #215)
- [x] `mash` guards the member `appliesTo` call, so a throw is `bad_mash` and a member's own refusal keeps its code.
- [x] `test/mash.test.mjs` covers both doors and both outcomes.
- [x] `docs/reference/writing-a-pack.md` and `docs/reference/hooks.md` record the predicate rule.
- [x] `changelog.d/hardening-mash-applies.md` carries the note; no tag is created in this pass.

## 1.1.0 - the seventy-seventh hardening pass (2026-12-21, promoted at #217)
- [x] `createResponseCache` guards the key copy, the subject read, the entry copy and the clock, so a throwing getter or proxy trap is `bad_event`.
- [x] `test/response-cache.test.mjs` covers an unreadable key, subject, entry and clock.
- [x] `docs/reference/classifiers.md` records the readable-cache rule.
- [x] `changelog.d/hardening-cache-read.md` carries the note; no tag is created in this pass.

## 1.1.0 - the seventy-eighth hardening pass (2026-12-21, promoted at #219)
- [x] `createSubjectBudgets.record` accounts a call the forge already answered, even past the cap.
- [x] `sendReads` uses `record` for a non-304, so a conditional 200 is no longer dropped from the count.
- [x] `test/subject-budget.test.mjs` and `test/response-cache.test.mjs` prove the overshoot is recorded.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the pre-flight and after-the-fact doors.
- [x] `changelog.d/hardening-record-overshoot.md` carries the note; no tag is created in this pass.

## 1.1.0 - the seventy-ninth hardening pass (2026-12-21, promoted at #221)
- [x] `mash` guards each member `decide` call, so a throw is `bad_mash` and a member's own refusal keeps its code.
- [x] `test/mash.test.mjs` covers both outcomes.
- [x] `docs/reference/writing-a-pack.md` and `docs/reference/hooks.md` record the member decide rule.
- [x] `changelog.d/hardening-mash-decide.md` carries the note; no tag is created in this pass.

## 1.1.0 - the eightieth hardening pass (2026-12-21, promoted at #222)
- [x] `sendPlan` and `sendReads` check the budget shape: `peek`, `spend`, positive `windowMs`, and a `record` that is a function when present.
- [x] `test/subject-budget.test.mjs` refuses a missing method, missing window, and non-function record at both gates.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the budget shape.
- [x] `changelog.d/hardening-budget-shape.md` carries the note; no tag is created in this pass.

## 1.1.0 - the eighty-first hardening pass (2026-12-21, promoted at #223)
- [x] `src/worker-child.mjs` guards `pack.appliesTo`, so a fault is `worker_failed` naming the pack and predicate, and a refusal keeps its code.
- [x] `test/worker.test.mjs` refuses a sandboxed predicate that throws.
- [x] `spec/worker.md` and `docs/reference/runtime.md` record the fault row.
- [x] `changelog.d/hardening-worker-applies.md` carries the note; no tag is created in this pass.

## 1.1.0 - the eighty-second hardening pass (2026-12-21, promoted at #225)
- [x] `sendPlan` and `sendReads` check the in-flight cap shape: `acquire`, `release`, positive finite `waitSeconds`.
- [x] `test/in-flight.test.mjs` refuses a missing method and a `NaN` wait at both gates.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the cap shape.
- [x] `changelog.d/hardening-in-flight-shape.md` carries the note; no tag is created in this pass.

## 1.1.0 - the eighty-third hardening pass (2026-12-21, promoted at #227)
- [x] `connectors/github-rest/gate.js` imports `errorText`, so a budget or cap field that cannot be read is `bad_event`, not a `ReferenceError`.
- [x] `readBudget` and `readInFlight` copy the fields once and every later call uses the copy.
- [x] `test/subject-budget.test.mjs` and `test/in-flight.test.mjs` cover a throwing getter and a getter that changes after the gate.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the read-once rule.
- [x] `changelog.d/hardening-read-once.md` carries the note; no tag is created in this pass.

## 1.1.0 - the eighty-fourth hardening pass (2026-12-21, promoted at #229)
- [x] `connectors/github-rest/gate.js` reads a response cache's `key`, `get`, `set` and `run` once through `readCache`.
- [x] A cached etag is read once and must be a string or null; a non-string is `bad_event`, not a conditional read that skips the budget.
- [x] `test/response-cache.test.mjs` covers a throwing cache field, a method that changes after the gate, and a non-string etag.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the cache read-once rule.
- [x] `changelog.d/hardening-cache-read-once.md` carries the note; no tag is created in this pass.

## 1.1.0 - the eighty-fifth hardening pass (2026-12-21, promoted at #231)
- [x] `connectors/github-rest/gate.js` copies a single `subject` once before the plan is walked, so a getter cannot spend one plan from two rows.
- [x] A subject must name a kind, and a call subject, `subjects` function or `subjects` table that cannot be read is `bad_event`.
- [x] `test/subject-budget.test.mjs` covers a changing subject, a throwing subject and call subject, and a subject with no kind.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the subject rule.
- [x] `changelog.d/hardening-subject-read-once.md` carries the note; no tag is created in this pass.

## 1.1.0 - the eighty-sixth hardening pass (2026-12-21, promoted at #233)
- [x] `connectors/github-rest/gate.js` copies a read and its op once before the cache key and the transport, so a getter cannot key one read and dial another.
- [x] A read whose id, op or method cannot be read is `bad_event`, not a raw error.
- [x] `test/response-cache.test.mjs` covers a changing id and method and a throwing id, op and method.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the read copy.
- [x] `changelog.d/hardening-read-copy.md` carries the note; no tag is created in this pass.

## 1.1.0 - the eighty-seventh hardening pass (2026-12-21, promoted at #235)
- [x] `connectors/github-rest/gate.js` copies and freezes each `sendPlan` call once, so a weight or id getter cannot spend one value and report another.
- [x] `sendPlan` requires a non-empty call id, because an unnamed call is not a receipt.
- [x] `test/subject-budget.test.mjs` covers a changing weight, a changing id, a missing id, and a throwing weight.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the call copy.
- [x] `changelog.d/hardening-call-copy.md` carries the note; no tag is created in this pass.

## 1.1.0 - the eighty-eighth hardening pass (2026-12-21, promoted at #237)
- [x] `connectors/github-rest/gate.js` copies each `planWrites` operation and the classifier answer once, so a getter cannot classify one write and record another.
- [x] `sendPlan` copies and freezes each call's `op` and `headers`, so a transport cannot rewrite the receipt after the spend.
- [x] An unreadable operation, classifier answer, op or headers is `bad_event`.
- [x] `test/subject-budget.test.mjs` covers a changing id and method, a throwing id and classifier class, and frozen op and headers.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the rule.
- [x] `changelog.d/hardening-plan-operation-copy.md` carries the note; no tag is created in this pass.

## 1.1.0 - the eighty-ninth hardening pass (2026-12-21, promoted at #239)
- [x] `connectors/github-rest/gate.js` serializes each payload once, parses the string back and deep freezes it before the classifier sees it, so a classifier or transport cannot rewrite the receipt.
- [x] `call` deep freezes every payload, including the array `squash` builds.
- [x] A `toJSON` payload is normalized to the JSON the wire carries instead of keeping a function on the call.
- [x] `test/subject-budget.test.mjs` covers a deep frozen payload, an untouched caller object, and a `toJSON` payload.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the rule.
- [x] `changelog.d/hardening-payload-copy.md` carries the note; no tag is created in this pass.

## 1.1.0 - the ninetieth hardening pass (2026-12-21, promoted at #241)
- [x] `connectors/github-rest/gate.js` copies each per-call subject once per object and freezes it, so a shared subject cannot spend one plan from two rows.
- [x] `sendPlan` copies and deep freezes a custom call payload without freezing the caller's object.
- [x] `src/levers.mjs` copies and freezes the op `squash` returns, so a later mutation of the input cannot rewrite the merged call.
- [x] `test/subject-budget.test.mjs` and `test/levers.test.mjs` cover the three paths.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the rules.
- [x] `changelog.d/hardening-nested-data.md` carries the note; no tag is created in this pass.

## 1.1.0 - the ninety-first hardening pass (2026-12-21, promoted at #243)
- [x] `connectors/github-rest/gate.js` copies each cache entry once before the store and the 304 receipt read its body and status.
- [x] A non-object cache entry is `bad_event` rather than a spread of whatever the cache returned.
- [x] `test/response-cache.test.mjs` drives a cache entry whose body and status getters change on every read.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the rule.
- [x] `changelog.d/hardening-cache-entry-copy.md` carries the note; no tag is created in this pass.

## 1.1.0 - the ninety-second hardening pass (2026-12-21, promoted at #245)
- [x] `connectors/github-rest/gate.js` pins the cache entry read at `store.get` as both the validator and the 304 body, so `store.run` cannot substitute another entry.
- [x] A 304 is refused unless the gate sent a non-empty validator.
- [x] `sendPlan` and `sendReads` copy the transport response once and freeze its headers and body before backoff and the receipt read it.
- [x] `test/response-cache.test.mjs` and `test/subject-budget.test.mjs` cover the three paths.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the rules.
- [x] `changelog.d/hardening-cache-pin.md` carries the note; no tag is created in this pass.

## 1.1.0 - the ninety-third hardening pass (2026-12-21, promoted at #247)
- [x] `src/copy.mjs` is the one copy helper: plain records and arrays are walked, and a Date, Map, Set or Buffer is cloned instead of flattened to `{}`.
- [x] `coalesce`, `pace` and `deferEvent` return frozen copies, and `squash` freezes its payload and absorbed ids, so a caller cannot mutate a lever result through its input.
- [x] `test/subject-budget.test.mjs` covers a non-JSON response body; `test/levers.test.mjs` covers the lever copies; `test/agent-classifier.test.mjs` sorts a copy of the frozen `from` list.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the rules.
- [x] `changelog.d/hardening-copy-module.md` carries the note; no tag is created in this pass.

## 1.1.0 - the ninety-fourth hardening pass (2026-12-21, promoted at #249)
- [x] `src/cache.mjs` copies and freezes a stored body, so a caller cannot mutate a cached answer after `set`.
- [x] `src/trace.mjs` copies and freezes every plan and settle entry, returns a frozen `entries` list, and returns a frozen `toJSON` copy.
- [x] `test/response-cache.test.mjs` and `test/trace.test.mjs` cover both.
- [x] `docs/reference/classifiers.md` and `docs/reference/pipe-contract.md` record the rules.
- [x] `changelog.d/hardening-cache-body-trace.md` carries the note; no tag is created in this pass.

## 1.1.0 - the ninety-fifth hardening pass (2026-12-21, promoted at #251)
- [x] `src/table.mjs` copies and freezes a table pack's answers, fallback and property list, so a later manifest mutation cannot rewrite a decision.
- [x] `src/hooks.mjs` caches the validated pack hook table per pack object, so `runPackHooks` cannot read a different table on a later point.
- [x] `test/table.test.mjs` and `test/hooks.test.mjs` cover both.
- [x] `docs/reference/classifiers.md`, `docs/reference/hooks.md` and `docs/reference/pipe-contract.md` record the rules.
- [x] `changelog.d/hardening-table-hooks.md` carries the note; no tag is created in this pass.

## 1.1.0 - the ninety-sixth hardening pass (2026-12-21, promoted at #253)
- [x] `src/records.mjs` copies a record's own fields before validation, so a stateful getter cannot answer one kind to the first check and another to the meta lookup.
- [x] `test/records.test.mjs` covers the getter.

## 1.1.0 - the ninety-seventh hardening pass (2026-12-21, promoted at #253)
- [x] `src/levers.mjs` returns frozen copies from `expire`, so a live or aged-out event cannot be rewritten through the result.
- [x] `test/levers.test.mjs` mutates an expired input event.

## 1.1.0 - the ninety-eighth hardening pass (2026-12-21, promoted at #253)
- [x] `src/trace.mjs` copies and freezes a trace document at `fromJSON`, so validation and audit read one document.
- [x] `test/trace.test.mjs` uses a stateful `schema` getter; the identity assertion is a deep equality on the copy.
- [x] `docs/reference/records.md`, `docs/reference/pipe-contract.md` and three changelog fragments record the passes; no tag is created.

## 1.1.0 - the ninety-ninth hardening pass (2026-12-21, promoted at #255)
- [x] `src/records.mjs` reads `trace.entries` once in `actionOf`, validates that list and walks it, so a stateful getter cannot answer the shape check and the receipt differently.
- [x] `test/records.test.mjs` covers the getter.
- [x] `docs/reference/records.md`, `docs/reference/pipe-contract.md` and `changelog.d/hardening-action-entries.md` record the pass; no tag is created.

## 1.1.0 - the one-hundredth hardening pass (2026-12-21, promoted at #257)
- [x] `src/stages.mjs` freezes every stage receipt and returns frozen copies from `done()` and `receipts()`, so a caller cannot rewrite what the stage recorded.
- [x] `src/stages.mjs` copies the groups and objects a narrowed traveler advertises, so a later member mutation cannot change the stage's declared authority.
- [x] `test/stages.test.mjs` covers both.

## 1.1.0 - the one-hundred-first hardening pass (2026-12-21, promoted at #257)
- [x] `src/renderings.mjs` reads `dials` and `send` once and returns a frozen copy, so a stateful getter cannot pass the staging gate and then dial.
- [x] `test/tiers-renderings.test.mjs` covers the stateful `dials` getter.

## 1.1.0 - the one-hundred-second hardening pass (2026-12-21, promoted at #257)
- [x] `src/harness.mjs` reads a rendering's `name`, `dials` and `send` once and uses the frozen copy for the whole run.
- [x] `test/harness.test.mjs` covers a `send` getter that disappears after validation.
- [x] `docs/reference/stages.md`, `docs/reference/pipe-contract.md` and two changelog fragments record the passes; no tag is created.

## 1.1.0 - the one-hundred-third hardening pass (2026-12-21, promoted at #259)
- [x] `src/traveler.mjs` reads a guard's id, layer, permissions and objects once and freezes the lists, so a stateful getter cannot hide a revoked grant from the comparison.
- [x] `test/traveler.test.mjs` covers a permissions getter that drops `dial` on the second read.

## 1.1.0 - the one-hundred-fourth hardening pass (2026-12-21, promoted at #259)
- [x] `src/worker.mjs` reads a traveler's permissions once in `workerPermissions` and uses the frozen copy in both `runWorker` and `runForeignWorker`, so a getter cannot pass validation and hand the child a different init grant.
- [x] `test/worker.test.mjs` covers a permissions getter that empties after the first read.
- [x] `docs/reference/registry.md`, `docs/reference/runtime.md`, `docs/reference/pipe-contract.md` and two changelog fragments record the passes; no tag is created.

## 1.1.0 - the one-hundred-fifth hardening pass (2026-12-21, promoted at #261)
- [x] `src/harness.mjs` reads a pack's id, decide, members and hook table once into a frozen handle, so a stateful getter cannot pass the gate under one identity and name the receipt under another.
- [x] `test/harness.test.mjs` covers the pack id getter.
## 1.1.0 - the one-hundred-sixth hardening pass (2026-12-21, promoted at #261)
- [x] `src/harness.mjs` reads a traveler's id and assert once into a frozen handle, so the id that passed the gate is the id every receipt attributes.
- [x] `test/harness.test.mjs` covers the traveler id getter.
- [x] `docs/reference/runtime.md`, `docs/reference/pipe-contract.md` and two changelog fragments record the passes; no tag is created.

## 1.1.0 - the one-hundred-seventh hardening pass (2026-12-21, promoted at #263)
- [x] `src/mash.mjs` freezes the composed mash, so a caller cannot replace `decide` or `members` after the engine validated the composition.
- [x] `test/mash.test.mjs` covers the frozen composition.
## 1.1.0 - the one-hundred-eighth hardening pass (2026-12-21, promoted at #263)
- [x] `src/packs.mjs` returns a frozen copy of a loaded pack's manifest, so the file's claims cannot be rewritten through the pack handle.
- [x] `test/hooks.test.mjs` covers the frozen manifest.
- [x] `docs/reference/pipe-contract.md` and two changelog fragments record the passes; no tag is created.

## 1.1.0 - hardening passes one-hundred-ninth through one-hundred-twentieth (2026-12-21, promoted at #265)
- [x] `src/stages.mjs` pins a cast member's id, layer, groups, permissions, objects, may and assert once; a stateful getter cannot leave a TypeError during narrowing.
- [x] `src/contract.mjs` copies and freezes a receipt's attribution and outcome, so nested evidence cannot be relabelled.
- [x] `src/harness.mjs` freezes a run's receipts and queue, so the result cannot be extended after the run.
- [x] `src/packs.mjs` freezes a loaded pack's id, decide, manifest and hooks.
- [x] `src/records.mjs` returns the validated record copy instead of the original.
- [x] `src/fabric.mjs`, `src/trace.mjs`, `src/stages.mjs`, `src/table.mjs`, `src/renderings.mjs` and `src/hooks.mjs` freeze their returned handles.
- [x] `src/records.mjs` freezes a fan-out body, which the hash names.
- [x] Tests cover each object and `docs/reference/pipe-contract.md` and `runtime.md` record the rule; no tag is created.

## 1.1.0 - hardening passes one-hundred-twenty-first through one-hundred-thirtieth (2026-12-21, promoted at #267)
- [x] `src/levers.mjs`: a squash result is deep-frozen, and `expiresAt` and `seq` are read once.
- [x] `src/worker.mjs`: a non-zero exit after output is `worker_failed`, `ready` must be first, and `ready.id` must equal the manifest name.
- [x] `ports/python/pipestruct/worker.py`: an event message without an event object is `worker_protocol`, and permissions must be a list of names.
- [x] `src/worker-child.mjs`: a pack entry's id, decide and appliesTo are read once, and a non-string id is announced through `show`.
- [x] `src/harness.mjs`: mixed merge modes for one key are `bad_decision` at plan time.
- [x] Tests cover each edge; `spec/worker.md` and `docs/reference/pipe-contract.md` record the wire rules; no tag is created.

## 1.1.0 - hardening passes one-hundred-thirty-first through one-hundred-fortieth (2026-12-21, promoted at #269)
- [x] `src/registry.mjs`: a provisioned instance and the table are frozen; the armed key moves through an accessor.
- [x] `src/tenants.mjs`: a throwing or non-finite clock is `bad_tenant` instead of a raw rejection.
- [x] `src/harness.mjs`: a present non-integer `seq` is `bad_event`, and a stage and a trace are read once.
- [x] `src/stages.mjs`, `src/trace.mjs`, `src/renderings.mjs`: a done summary, audit findings and each rendering object are frozen.
- [x] `src/worker.mjs`: a worker spec's command is a frozen copy.
- [x] `src/refusals.mjs`: an options getter that throws is `bad_usage`.
- [x] Tests cover each edge; `spec/SPEC.md` and `docs/reference/pipe-contract.md` record the rules; no tag is created.

## 1.1.0 - hardening passes one-hundred-forty-first through one-hundred-fiftieth (2026-12-21, promoted at #271)
- [x] `src/budget.mjs`: a reset with a null subject value is `bad_event` instead of clearing every row.
- [x] `src/mash.mjs`, `src/renderings.mjs`, `src/table.mjs`, `src/trace.mjs`, `src/agent.mjs`, `src/fabric.mjs`: throwing declaration, option and lookup getters are the door's own refusal code.
- [x] `src/copy.mjs`: a value the copy cannot read is `bad_event`; a revoked Proxy no longer leaks a `TypeError`.
- [x] `src/records.mjs`: a record key read that throws is `schema_violation`.
- [x] Tests cover each edge; `spec/SPEC.md` and `docs/reference/pipe-contract.md` record the rules; no tag is created.

- [x] Follow-up: `resetAll()` is the named whole-table clear, the soak uses it, and a null subject reset remains `bad_event`.

## 1.1.0 - hardening passes one-hundred-fifty-first through one-hundred-sixtieth (2026-12-21, promoted at #275)
## 1.1.0 - hardening passes one-hundred-sixty-first through one-hundred-seventieth (2026-12-21, promoted at #277)
## 1.1.0 - hardening passes one-hundred-seventy-first through one-hundred-eightieth (2026-12-21, promoted at #279)
## 1.1.0 - hardening passes one-hundred-eighty-first through one-hundred-ninetieth (2026-12-21, promoted at #281)
## 1.1.0 - hardening passes one-hundred-ninety-first through two-hundredth (2026-12-21, promoted at #283)
- [x] `src/verbs.mjs`: a trace path is checked with `lstat`, so a link or dangling link is refused before the run.
- [x] `connectors/github-rest/gate.js`: a joined cache flight validates a 304 against the flight's own entry.
- [x] `src/worker.mjs`: a worker timeout of zero is refused, because zero disables the deadline.
- [x] `src/harness.mjs`, `src/fabric.mjs`, `src/agent.mjs`, `src/classify.mjs`: extension fields are copied once and refused by name.
- [x] `src/layers.mjs`: linked layer entries are walked or refused, nested strays are carried, and a linked root is resolved.
- [x] Tests cover each edge; `spec/SPEC.md` and runtime docs record the rules; no tag is created.

- [x] `src/refusals.mjs`: a write opens with `O_NOFOLLOW` and truncates only after the regular-file check.
- [x] `src/ledger.mjs`: a lock held by a live pid is not broken as stale.
- [x] `src/harness.mjs`, `services/token-bucket`: the budget is checked before the pace token, and `release` returns a token without crossing capacity.
- [x] `src/classify.mjs`: provider callbacks that throw are `bad_event`.
- [x] `src/harness.mjs`, `connectors/github-rest/gate.js`: a throwing transport is `transport_failed`.
- [x] `src/table.mjs`, `src/levers.mjs`, `src/tenants.mjs`, `src/budget.mjs`: nested extension fields are copied once and refused by name.
- [x] Tests cover each edge; `spec/SPEC.md` and docs record the rules; no tag is created.

- [x] `src/ledger.mjs`: a lock carries an owner token; a holder cannot release a lock it no longer owns.
- [x] `connectors/github-rest/gate.js`: a 304 uses the body the flight validated; a hand-built plan is checked at the transport door.
- [x] `src/cache.mjs`: a flight is registered before its loader runs.
- [x] `src/traveler.mjs`, `src/records.mjs`, `src/renderings.mjs`, `src/verbs.mjs`: clock, record field, file payload and replay tier edges.
- [x] Tests cover each edge; `spec/SPEC.md` records the lock and flight rules; no tag is created.

- [x] `connectors/github-rest/gate.js`: a plan refuses a missing method or path, a control character, a malformed sequence, and a classifier answer that is not its shape; a backoff result is bounded.
- [x] `src/records.mjs`: a fan-out counts a deferred forward as a deferral.
- [x] `ports/python/`: a malformed sequence is refused and a keyless coalesce groups by id.
- [x] `services/token-bucket/`, `src/hooks.mjs`, `src/fabric.mjs`: clock, registration and validation reads are guarded.
- [x] Tests cover each edge; `spec/SPEC.md` records the operation rule; no tag is created.

- [x] `src/levers.mjs`: a squash id is a non-empty string, and squash, coalesce, pace and deferral read each event once.
- [x] `src/table.mjs`, `src/classify.mjs`, `src/fabric.mjs`: event, manifest, operation and declaration getters are the door's refusal code.
- [x] `src/layers.mjs`: an unreadable layer source is a finding, not a stack.
- [x] `src/records.mjs`, `src/agent.mjs`: record meta and agent gate reads are guarded.
- [x] Tests cover each edge; `spec/SPEC.md` and `docs/reference/pipe-contract.md` record the rules; no tag is created.

## 1.1.0 - hardening passes two-hundred-first through two-hundred-tenth (2026-12-21, promoted at #285)
- [x] `src/refusals.mjs` and authority doors: control files are read with `noFollow`; data files may still be links.
- [x] `src/cache.mjs` and the connector gate: a failed store is atomic and a custom flight is copied before it is read.
- [x] `src/worker.mjs`: ready ordering, unknown message kinds, whitespace-only exits, dangling labels and sparse permissions are refusals.
- [x] `src/lint.mjs`: dangling and file-linked packs are findings.
- [x] Tests and docs cover each edge; no version change and no tag.

## 1.1.0 - hardening passes two-hundred-eleventh through two-hundred-nineteenth (2026-12-21, promoted at #287)
- [x] `src/worker.mjs`: the child environment is an allowlist, sparse event and command lists are refused, and non-object wire lines are `worker_protocol`.
- [x] `src/worker-child.mjs`: a thrown refusal whose fields throw is `worker_failed`, not a child stack.
- [x] `src/cache.mjs` and the connector gate: a flight reads its entry at start, and only `run` may be async.
- [x] `src/surface.mjs`: a linked `package.json` does not decide the entry module type.
- [x] Tests and docs cover each edge; no version change and no tag.

## 1.1.0 - hardening passes two-hundred-twentieth through two-hundred-twenty-third (2026-12-21, promoted at #289)
- [x] `connectors/github-rest/gate.js`: a transport response has a status from 100 to 599 and headers as an object or null, on reads, writes and cache flights.
- [x] `src/worker-child.mjs`: each line is written before exit, so a refusal cannot be lost in a queued stdout buffer.
- [x] `src/worker.mjs`: a throwing traveler id or assert getter is `unknown_traveler`, and assert is read once.
- [x] Tests and docs cover each edge; no version change and no tag.

## 1.1.0 - hardening passes two-hundred-twenty-fourth and two-hundred-twenty-fifth (2026-12-21, promoted at #291)
- [x] `ports/python/pipestruct/worker.py`: a JSON constant is refused at parse time, and an unserializable decision is `worker_protocol`.
- [x] `src/worker.mjs`: a hostile event list is copied behind a guard, so a throwing length or index trap is `bad_event`.
- [x] Tests and docs cover each edge; no version change and no tag.

## 1.1.0 - hardening pass two-hundred-twenty-sixth (2026-12-21, promoted at #293)
- [x] `src/refusals.mjs`: `noFollow` uses an `lstat` precheck where `O_NOFOLLOW` is unavailable, so a control-file link is refused on every platform.
- [x] The cache loader's lack of a timer is recorded as a settled call: timeout belongs to the transport.
- [x] Test and docs cover the edge; no version change and no tag.

## 1.1.0 - hardening passes two-hundred-twenty-seventh and two-hundred-twenty-eighth (2026-12-21, promoted at #295)
- [x] `src/verbs.mjs` and the control-file doors: a dangling `worker.json` is `bad_manifest`, not an in-process pack, through `lstat`-based `pathExists`.
- [x] `bin/cli.mjs`: only `--budget` is coerced to a number, so numeric filenames and action ids work.
- [x] `src/records.mjs`: sparse trace entries and fan-out attempts lists are refused by index.
- [x] Tests and docs cover each edge; no version change and no tag.

## 1.1.0 - docs lane and worker short stream (2026-12-27, promoted at #301 and #302)
- [x] `.github/workflows/docs-deploy.yml` replaces `docs.yml`: the family caller adds a `sync-check` job, a pull-request build trigger, and `site.config.js` in the path filter while the deploy stays gated to `main`. Live references and the changelog fragment name the new lane.
- [x] `src/worker.mjs`: a short worker stream is refused as `worker_protocol` with both counts before the first receipt or send. A child that answered once for two events used to settle the first event, so a partial plan could dial; `test/worker-wire.test.mjs` holds a spy rendering that proves no call happened.
- [x] The generated `docs/apps.md` stays out because coreforge now fixes the generator (`dhaupin/coreforge#521`): `app` is a protected CLI verb and `coreforge.provider`, `coreforge.providers`, `coreforge.plan` and `coreforge.recipe` stay the tool's namespace. `docs/packages.md` stays out because this tree has no `docs.packages` and no npm workspace roster.

## 1.1.1 - the lint/loader pass (2026-12-27, promoted at #313, #315 and #318)
- [x] `src/lint.mjs`: a pack entry that is a directory or a FIFO is `bad_manifest` in the lint, not only in the runner. The manifest check proved existence and confinement and not the shape `statSync` names.
- [x] `src/lint.mjs`: any entry named `pack.json` marks a pack. The walk tested `Dirent.isFile()`, which is false for a directory, a leaf link, a FIFO and a device, so a malformed manifest was walked past while `loadPack` refused the same directory.
- [x] `test/lint-cli.test.mjs` pins both, and `test/worker-wire.test.mjs` adds the directory entry to the CLI cases that already hold a missing entry and an escaping one.
- [x] `version:set 1.1.1` folds both fragments, the announcement post is live, and no new surface, wire or vocabulary ships.

## Queue watch (autopilot)
- **1.1.1 is published and released**: `v1.1.1` tagged at `6e6b984` from `main`; the tag run published over OIDC with provenance, the GitHub release carries the same tarball, and npm `latest` is 1.1.1. 1.1.0 and 1.0.0 remain available.
- **0.9.0 remains available**: on npm (`v0.9.0` at `9fe2d7d`), GitHub release with the same tarball. The trusted publisher is configured for `publish.yml`, and the 1.0.0 tag run's `verify` leg passed, so the 0.x provenance gap is not on the current path.
- Zero open issues. The three Dependabot PRs are taken as one tested PR: `actions/checkout` 4 to 7.0.1, `actions/setup-node` 4 to 7.2.0, and the freestruct docs lane 1.5 to 1.6. The action pins match what `publish.yml` has run since 0.9.0, so the tag lane already proves them.
- Nothing from packstruct is waiting on us; its `entry` rule is answered (required), and packstruct 1.4.0 publishes the `worker` profile, so the shipped foreign pack is `packs/public/pipe-python-rules`. coreforge 1.11.0 is installed and the lane is re-rendered; the only lane gap left is the 0.x token-provenance check for a manual cut, and 1.x is OIDC, so it is not on the path.
- Next pass through the clay: the next extension-surface hardening pass. The shipped foreign pack is done and the two lint doors are closed.
