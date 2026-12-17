# labs/TASKS.md - pipestruct

Last updated: 2026-12-17 (PRD landed, nothing built, queue ordered by what unblocks the most)

The queue is ordered so that no item needs a later item to be true. P0 needs no code. P1 needs no harness. P2 is the first thing that runs.

## Landing queue

### P0 - claim the ground (no code, one sitting)

- [ ] `npx govstruct names pipestruct --network` and record the answer. The verb probes npm, GitHub, and the roster. `pipestruct` is not in `names.reserved` today, so this is the first fact to establish and the one that can still change the name. Receipt: the verb's output pasted into the work log.
- [ ] Reserve the name in railyard's `packs/public/family/family.json` `names.reserved`, and retire the ghost `flowforge` in the same commit, since it was renamed `coreforge` and a reserved name for a member that no longer exists is drift of exactly the kind the family refuses.
- [ ] Stamp the tree: `monoforge new ./pipestruct`, then fill every `FORGE-TODO` slot. The doctor refuses an unfilled slot, so this is done when `monoforge doctor ./pipestruct` is green, not when the files exist.
- [ ] Write the member record `packs/public/family/members/pipestruct.json` (`role: arm`, `needs: [{packstruct, ">=1"}]`) and `compliance/pipestruct.json`. Gate: `railyard family doctor`.
- [ ] Fix the stale arm count in railyard's PRD (says five, roster has six, pipestruct makes seven). Same commit as the roster change, because prose and roster disagreeing is the drift the frame's doctor exists to refuse.

### P1 - the spec surface (no harness needed)

- [ ] `packstruct/profiles/pipe.md` plus the section 3 row. Write it the way `scenario.md` is written: declare the module shape here, link to the authoritative contract in this repo, never copy it. Gate: `npx packstruct lint packs/` over this repo's own packs.
- [ ] `docs/reference/pipe-contract.md`, the host-owned authority: what `ctx` carries, the five normative properties from PRD section 6, the verdict vocabulary, the ledger shape, and the two honest non-verdicts.
- [ ] `spec/refusals.json` with namespaced `pipestruct_*` codes, and a `src/refusals.mjs` that refuses to emit an unregistered code. Copy monoforge's shape: a typo cannot become a logged refusal. Exit codes 0/1/2.
- [ ] `spec/SPEC.md` for the pipe grammar itself: pipe, policy, rendering, key. Keep it to what v0.1 ships, so the spec cannot describe a pipe the harness cannot run.

### P2 - the harness (first running code)

- [ ] `lib/harness.mjs`: config load, pack load through packstruct's rules (manifest first, entry must exist, id collision refuses), and the virtual rendering. Zero dependencies, zero sockets.
- [ ] The five properties as the battery, one test each, each with a fixture that breaks it. A property with no failing fixture is a wish.
- [ ] The ledger: `labs/pipeledger.json` write, verify, and the gate rule (fail on new LEAKED or HELD-to-LEAKED regression, never on an accepted risk). Copy `crashledger.json`'s semantics, not its code.
- [ ] The differential guard: a pack whose control defers or drops returns a vacuous result and never HELD. Negative test required, because this is the rule the lazy implementation defeats.
- [ ] `bin/pipestruct.mjs` dispatcher plus `lib/verbs.js` as the one door, CLI first. MCP and headless come later and project the same table.

### P3 - the three packs (v0.1 scope)

- [ ] `pipe-conditional-cache`: authenticated conditional requests, ETag and `If-None-Match` stored per endpoint, 304 counted as free and reported as SHAPED. This is the biggest single win for a user treating the forge as a database, so it goes first.
- [ ] `pipe-write-coalesce`: per-key trailing debounce, `maxWaitMs` ceiling so continuous load cannot starve the merge, force-push exempt, conservation checked. Properties 1, 2, and 5 are the test set.
- [ ] `pipe-mutative-pace`: serialized queue instead of concurrent requests, one second between mutative calls, `retry-after` obedience, `x-poll-interval` honored. Properties 3 and 4 are the test set.
- [ ] Migrate `burst-wall` and `cost-amplification` out of crashtest into pipestruct packs, with crashtest's catalog updated in the same wave so no finding is double-owned. Receipt: both repos' suites green, and the crashledger shows the two findings retired rather than lost.

### P4 - the integrations (needs P2 green)

- [ ] Implement `railyard/lib/connectors/CONTRACT.md` and register as a third factory in `railyard/lib/connectors/index.js`. The record shape, namespaced refusals, never throw, a missing tool reported. Gate: `connector.list` reports it and railyard's suite stays green.
- [ ] Write the relay receipt before touching either relay: render vant's `web/relay` and the r/2 webhook route, plus gistory's `sync-relay-shapes`, as pipes in one table. This is the describe half of describe-then-converge, and it is the deliverable that stops a fourth relay.
- [ ] Point vant's `remote.js` at the `forge` rendering for one provider behind a config flag, and publish the before-and-after: requests per hour and how many answered 304. One provider, measured, is worth more than five providers claimed.
- [ ] Add `needs: pipestruct` to vant and railyard's member records, and check that `govstruct impact pipestruct` answers both. If it answers nothing, the integration is prose.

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

## Work log

Newest last, the coreforge convention.

### 2026-12-17 - the PRD, and the three findings that came out of writing it

**The project started as a runner and that was the wrong word.** railyard's `docs/ci-runners.md` already answers the runner question end to end, from concurrency groups through an ephemeral self-hosted runner with a systemd unit and a billing backstop, and it closes by naming the cheapest posture for a tree shaped like this one. So the runner leg is settled practice, not a product. What is not settled is the transport: the pacing, the coalescing, the conditional cache, and the receipt. That is the product, and it is a fraction of the runner that was originally sketched.

**Three findings from reading the trees, each recorded because each is drift rather than taste.** First, `pipestruct` is absent from `names.reserved`, which is the one fact that can still change the name, so `govstruct names` is the first item in the queue rather than a formality. Second, railyard's PRD says "the five arms" and lists five while the roster has carried six since tresridge, which is a hand-copied number on a truth surface and therefore the exact class the family refuses. Third, `family.json` still reserves `flowforge`, which was renamed `coreforge`, so reserving `pipestruct` is the moment to retire a ghost name in the same commit.

**The shape came from crashtest, not from the relay.** `packs/public/egress-guard-shapes` is a pipe test living in the attack arm: it fires a hostile corpus at the target's own guard route, reads the decision dialect, and refuses to count a blanket-deny guard as a pass. Its manifest says "zero sockets: the guard answers in-process, the pack never dials." Two of its rulings transfer whole, and they are now pipestruct law: a throttle that stops everything proves nothing, so every pipe pack carries a control that must pass; and `skipped` and `unreadable` are honest non-verdicts that never color a ledger. The crashtest arm also already ships `guards/burst-wall` and `volume/cost-amplification`, which are transport assertions in a defense catalog, so pipestruct starts with a corpus instead of a blank page.

**Nothing was measured about pipestruct, because nothing exists.** The receipts in PRD section 12 are measurements of the family as it stands today: roster counts, line counts across vant's six transport files, the packstruct extension-point text, and the published limits the design targets. The first receipt this repo owes is a before-and-after on vant's own sync.
