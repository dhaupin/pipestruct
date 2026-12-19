# Plan

**Date:** 2026-12-17 **Branch:** staging **Status:** working document, revised as decisions land

## Where we are

Shipped this week, all on `staging` and green: the classifier engine with two providers (`src/classify.mjs`, `classifiers/`), the gate (`connectors/github-rest/gate.js`), the read gate in khf-wp with its proxy-identity fix, and the proof every marketing lane points at in `test/gate-conformance.test.mjs`. 291 tests, layers and core clean, docs gates green.

Open and not ours to decide alone: khf-wp pull requests 4 and 5, vant issue 789, and the `staging` to `main` release.

## Phase 0: land what is in flight (khf-wp)

Two pull requests, both `MERGEABLE` and `CLEAN`, neither with CI on pull requests (`crashtest.yml` does not run there), so the evidence is the local suites: band41, band38, band86, band87.

Order matters and is not negotiable: **5 before 4**. The proxy-identity fix is what makes the read gate count the right client. Merged the other way, the read gate would ship on top of a limiter that puts every visitor in one bucket, which is the defect we just proved with band87.

Version numbering, so each merge is shippable on its own:

| step | version | what a reader gets |
|---|---|---|
| merge 5 | 1.120.0 | the proxy fix alone |
| rebase 4 onto it | 1.121.0 | the read gate on top of a correct limiter |

Then the rollout, which is a separate decision from the merge: the read gate defaults to off, flips to `monitor` for a week with the refusal log watched, and only then to `enforce`. Nothing about the merge changes what the site does until that flip.

After both: regenerate the translation template so the stale fragments stop shipping, and update `DEPLOY.md` with the two-hop guidance as it now stands.

**Question 1:** do I merge 5 then 4 with that version split, or do you want the diffs in front of you first?

**Question 2:** who flips the gate from `monitor` to `enforce`, and is a week the right soak?

## Phase 1: the budget subject - LANDED

Built as decided: `classifier.subject()` names the kind, the caller supplies the credential, `createSubjectBudgets` keeps one row per subject, and a full row defers rather than drops. `src/budget.mjs`, 11 cases, and the soak runs three tokens through the week.

The classifier answers "what is this write". It does not yet answer "what does it spend from", and that is the difference between a throttle that is careful and one that is correct. GitHub counts per token, Slack per channel, Stripe per account, WordPress per address.

Shape I would build: `classifier.subject(operation)` returns a kind and an id (`token`, `channel`, `account`), the caller supplies the credential it is actually using, and the gate keeps one budget per subject instead of one per plan. The ledger already keys windows per subject, so the PHP side needs no schema change.

**Question 3:** should the subject be the classifier's answer with the caller supplying the credential, or fully the caller's business? The first keeps the knowledge next to the rules; the second keeps the engine ignorant of secrets. I lean to the first with the credential passed in, never derived.

## Phase 2: tresridge, timeboxed

Tresridge is a relation lint: declare the edge, resolve or refuse, with a reader seam so a tree that is not `.tres` still lints. The overlap with pipestruct is real but narrow, and it is not the crawl:

- an API schema is a tree of records with `$ref` edges, so "resolve or refuse" is exactly the check a classifier rule set needs;
- the useful product is a **drift lint**: every route in the spec has exactly one rule, and every rule points at a route that exists. That catches the day GitHub renames an endpoint and our rules silently stop matching;
- the bonus is a skeleton generator: crawl the spec, emit every route as `serial`, and let a human promote the ones that are provably replaces.

Decision rule: spike it as an offline tool in `scripts/`, one day, no runtime dependency. The engine stays zero-dep whatever happens. If the spike cannot lint one real OpenAPI document by the end of the day, drop it and write the drift test by hand.

**Question 4:** does tresridge already have a JSON reader, or is the seam only proven for `.tres`? And is the OpenAPI case one you want it to serve, or would that distort its grammar?

## Phase 3: the nine stages, enforced rather than declared - LANDED

A step is handed a narrowed traveler, `runPipe` takes a stage and refuses `ci/*`, `publish/*` and `request/after` by name, and the pipe acts through the stage's authority. Four cases in `test/stages.test.mjs`.

`src/stages.mjs` already carries the matrix: `before` decides and refuses, `during` acts and dials, `after` only observes, across `ci`, `publish` and `request`. What it does not do is constrain a run. `runPipe` takes a fabric and a traveler, not a stage, so today the matrix is a permission table nobody consults at the point of action.

The work: `runPipe` takes a stage, a step may only exercise a permission the stage grants, and `request/during` is where the gate lives. That closes the loop the user asked for in the first place: pre, gate, mitm, post, with the middle two unable to do the outer two's job.

## Phase 4: the vant adapter

Blocked on the answers in `dhaupin/vant#789`, and only on one of them: whether a coalesced acknowledgement is honest, and what a 403 means to the loop. The gate does not depend on either answer, so this phase waits without blocking anything else.

## Phase 5: staging to main

`main` is the release branch and has none of this. A release is a decision about what a version means, not a merge: the classifier engine and the gate are additive, the khf-wp work is not part of this repo, and the nine stages are not done. My read is that `0.2.0` is honest for what is on `staging` today and that the stages belong in `0.3.0`.

**Question 5:** do you want `0.2.0` cut now, or does `main` wait until the budget subject lands so the release has one story instead of two?

## Risks

| risk | how it bites | mitigation |
|---|---|---|
| rule drift | a forge renames a route and a rule silently stops matching, so writes become serial | the tresridge drift lint, or a hand-written test per provider |
| over-merging | a rule merges an artifact and a write is lost | the teeth: no merge without a named identity, plus the superseded list in every plan |
| the gate becomes the product | the engine ossifies around GitHub while other providers rot | two providers tested, and a third only when a real consumer asks |
| marketing outruns the code | a lane claims per-subject budgets before Phase 1 | the PRD's own rule: no claim the tests do not exercise |

## Decisions log

- 2026-12-17: the classifier is an engine with providers, not a GitHub function. GitHub keeps working through a thin face.
- 2026-12-17: marketing lanes are hobbyist, developer, enterprise and agent, with one proof each and no shared hero.
- 2026-12-17: pipestruct respects a limit, it does not evade one, and no lane may say otherwise.
