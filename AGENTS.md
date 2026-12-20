# AGENTS.md - pipestruct

## Identity
- **Name:** pipestruct (the transport layer for agents that talk to forges)
- **Repo:** dhaupin/pipestruct
- **Core law:** A pipe never dials unless its key is armed, and a throttle that stops everything proves nothing. Both halves are load bearing: the first is the safety invariant, the second is the reason the product exists, because a pipe that refuses all traffic is indistinguishable from an outage.

## Where we are
Read this before touching anything, then `labs/TASKS.md` for the full history.
- **Done and gated:** the nine stages (`ci|publish|request` x `before|during|after`, `src/stages.mjs`), the durable budget (`--ledger`) and the durable traveler (`--traveler`) with a guard that revokes mid-run, the second implementation (`ports/python/`) held to receipt parity, the dialect manifest (`ports/python/dialect.json`), and the docs build (the docs workflow was red on `bigdecimal` and 25 dead nav links; it is green now).
- **Next, in order:** a shipped foreign pack once packstruct settles whether `entry` is still required, then a third port only if a need arrives.
- **Also done:** khf-wp is no longer a blocked question. dhaupin/khf-wp#2 is answered from the code: no REST routes, no WooCommerce, and a limiter that is a compare-and-swap sliding window already proven under load (so our fixed-window ledger is a downgrade there). The real gap is that every gate in that plugin is a write gate, so public GETs are uncounted. dhaupin/khf-wp#4 (base `staging`, created from `main`) ships the fix: `includes/read-gate.php` on `parse_request` with its own `read` flow, off by default, `monitor` then `enforce`, plus `DEPLOY.md` 3.8.1 and a band suite whose logic legs run without WordPress (51 assertions) and whose live legs skip honestly. #3 was the docs-only version and is closed as superseded. `labs/field-report.md` holds the audit and what it changed here.
- **Also done:** `ReceiptLog` in the PHP example, the refusal log. Only refusals are written, so a normal day writes nothing and a spike writes one line per request that was not served. `after()` stays pure and the caller appends, because a witness that writes is not a witness. `test/php-http.test.mjs` asserts the log is empty when every request was answered and holds exactly the refusals when they were not.
- **Also done:** `src/surface.mjs`, the pack surface gate. A pack may import `contract` and `refusals` and nothing else: no host builtin, no dependency, no module in `src/`, no package root entry, no computed import, and none of the globals that reach past the frame (`process`, `fetch`, `eval`, `globalThis`, `createRequire`). It runs in `loadPack` before the import, in `runWorker` before the child is spawned, and in `lintPacks` as a report. `spec/pack-surface.md` is the contract, and `test/surface.test.mjs` proves with a marker file that a pack reaching for `node:fs` never runs. This also caught that `docs/reference/writing-a-pack.md` was teaching packs to `import ... from 'pipestruct'`, which is the whole frame; the example now uses `pipestruct/contract`.
- **Also done:** four runbooks in `docs/guides/` (Node, Python, PHP, WordPress) and a real HTTP harness (`ports/php/bin/serve.php`) that `test/php-http.test.mjs` drives with four workers, five simultaneous requests and one expected call to the work. The WordPress guide is the class table a WooCommerce site needs, and it says plainly that a cart must never share a counter with browsing.
- **Also done:** the PHP request lifecycle: `ports/php/src/ledger.php` (schema 2, keyed by subject and claim, a separate lock file so the document can be renamed) and `ports/php/examples/throttle.php` (`before` decides, `during` acts, `after` observes). `labs/throttle.md` records why the shape is leading-edge, why `defer` is absent, and what the gate does not protect.
- **Also done:** a second port in PHP (`ports/php/`, `php.reference`), held to the same seven cases, the same vocabulary and receipt parity by `test/dialect.test.mjs`. It is the embedding port: PHP 8, `require_once()`, no autoloader, no daemon, because the case behind it is a request-scoped throttle inside shared hosting.
- **Also done:** the `worker: 1` wire (`spec/worker.md`) with `worker.json` in a pack directory, so `pipestruct run --pack <dir>` decides in another language and the receipts are identical; `ports/python/pipestruct/worker.py` is the second child.
- **Not doing, with the reason recorded:** a `src/` to `lib/` rename (see Settled calls).

## Settled calls (do not re-litigate without new evidence)
- **`src/` stays `src/`.** There is no build step, so the name carries no lie, monoforge stamps `src/`, and half the siblings use it. A rename would churn every citation in `spec/SPEC.md` and the reading-order table in `ports/README.md` for no functional gain. Revisit only if a build or a bundled artifact appears.
- **Nine stages, not fourteen.** `before` decides and refuses, `during` acts and dials, `after` observes and never decides, across three lifecycles. The count is a consequence of the phases, not a target.
- **`--ledger` stays a flag.** Without it every invocation starts at zero, so a cron job's "100 calls a day" is really "100 per invocation" - the exact pattern that gets an account flagged.
- **A port gets no layer vocabulary.** Adapters, connectors and srv are privilege tiers inside one engine; a port is a peer. `labs/dialects.md` has the argument against vant and mycelium.
- **The traveler's registry lives inside the traveler document.** Two files that must agree are two files that can disagree, and the failure mode is a traveler granted by one registry and named by another.
- **A narrowed grant stops the run** (`not_granted`) instead of being ignored, because authority already handed to a handle cannot be taken back out of it.

## Mechanical conventions (this repo)
- Source lives in `src/`, CLI in `bin/`. Keep `package.json` exports/bin pointing at both.
- Fixtures are law: the negative test in `test/` asserts exact expected ids. Update fixtures and assertions in the same commit as a check change, and run `npm test` FIRST to see whether the change is planned or a regression you just caught by accident.
- All prose submits to the voice law: zero dashes of any kind, no AI-cliche constructions, plain declarative sentences only. The doctor enforces the dash part mechanically.
- Prose flows: never hard-wrap at a fixed column at commit time (the 72-column habit is dead). Paragraphs keep their natural length, and `scripts/unwrap-prose.cjs` joins hard-wrapped prose without touching frontmatter, fences, indented code, tables, headings, or thematic breaks. Run it over any markdown that regains the wrap.
- The walk-exit rule (the promotion rule, family law 2026-10-28, eyestruct@70dfbea): a manual walk is not done until nothing it found is uncommissioned. A probe that only ever lived in prose is a one-mortem; the walk's exit criterion is that every finding became permanent in the same session (a battery leg, a pack verdict row, or a named docket row) so future walks only see fresh ground. Walks DISCOVER classes; the battery REMEMBERS them.

## Product conventions (this repo, beyond the stamp)
- **The vocabulary is closed.** Verdicts, actions, operation classes and refusal codes are closed sets. A value outside the set is a refusal, never a new kind of finding. Adding a case means adding a registered code in `spec/refusals.json` in the same commit.
- **Nothing dials in a test.** `http` and `forge` refuse while unarmed and refuse again when armed without an injected transport. If a test needs a wire, it injects one. A test that reaches the network is a bug in the test.
- **One receipt per decision.** The harness writes the receipt exactly once, in the branch that owns the action. Pushing a receipt above the switch duplicates every forward and makes the first event answer for the second; that bug already happened once (see `models/public/pipestruct/errors.md`).
- **The trace is written before the effect.** Plan, decide, settle. Never assemble a record at the end, because a summary is what you get when you could not afford a record.
- **`audit` is exactly as strict as the contract, no stricter.** The last-write-wins check allows an earlier forward when it is a named exemption (the force push case). An audit that forbids legal policy gets switched off by the first person it annoys.
- **Levers stay pure.** No clock, no sockets, no module state. Pacing returns events carrying `at` so the schedule is data. A lever that reads a clock cannot be tested against a fixed list of events.
- **Isolation is the product.** Two provisioned instances share no reference, and `assertIsolated` refuses if they do. Never hoist instance state to module scope for convenience.
- **`staging` publishes and cannot dial.** That pairing is the tier's whole reason to exist. Do not relax it to a per rendering list, and do not widen it to "staging may not use file", which was the first wrong reading of the rule.
- **The test glob names its files.** `npm test` runs `test/*.test.mjs` so the fixtures under `test/fixtures/` stay fixtures; a bare `node --test` would import them as suites.
- **Placeholder tokens in prose.** The factory doctor greps for its own placeholder token and cannot tell prose from a stub. Describe the slot without spelling the token, or the doctor fails on the sentence that documents it.

## Release
- 0.2.0 through 0.4.0 shipped on the manual lane; the registry has nothing. The ladder is a manual npm release at 0.9.x, then 1.0.0, which flips OIDC trusted publishing. A 0.x tag now **skips the registry step and still cuts the GitHub release** from the CHANGELOG section; it used to fail the job, which put a red X on every legitimate manual tag.
- The version is one number in 24 places. `npm run version:set <semver>` writes them all and dates the changelog; `npm run version:check` refuses a tree where any copy disagrees, and CI runs it. Never hand-edit a version, and never hardcode one in a test - read `package.json`.
- CHANGELOG.md is Keep-a-Changelog. The `[Unreleased]` section is staged content: `version:set` flips it to a dated header and opens a fresh Unreleased above it. Never mint a patch version for a docs-only change.
- **Promote with a merge commit, never a squash.** `staging-ff-sync` keeps `staging` a fast-forward mirror of `main`; a squash leaves `staging` un-FF-able and the branch rule refuses the repair push.
- **`staging-ff-sync` moves `staging` under you.** After a promotion the workflow fast-forwards `staging` to `main`, so a local `staging` that still points at the pre-merge commit will be rejected on push. `git fetch origin staging && git rebase origin/staging` before pushing; the rebase is clean because the content is identical.

## The agent surface
- `classifiers/` is a provider per service, and the engine never learns a secret: a provider declares `subject: { kind, why }`, the caller supplies the value. Adding a service is a data file, not a branch in `src/classify.mjs`.
- `rule.weight` is what a call costs in the subject's units: an integer or a function, default 1. A merge sums its parts **only when a provider declared a weight** (the sum is the provider saying "billed per item"); a coalesced merge costs the survivor. The soak's totals are the regression test for this: 238/216/219 per token.
- `rule.abort` (coalescible only) turns a superseded write into a **cancellation**: `planWrites` returns `cancellations` beside `superseded`, and the caller makes the stop real. Refused on any class with no loser.
- `src/agent.mjs` reads an agent definition: Markdown + YAML front matter (the `.agents/agents/*.md` shape OpenHands established and coreforge adopted) plus a `gate` block binding provider, subject, the nine stages and a window. The front matter is closed, the tool vocabulary is `spec/agent-tools.json`, `schemas/agent.json` is the same schema for other hosts, and a test asserts both readers see one vocabulary. `pipestruct agent <file.md>` validates; `pipestruct agentSchema` prints it as data.
- The gate is load-bearing: `budgetsFor(agent)` builds the table, `runPipe({ stage, agent })` refuses an undeclared stage, `assertProvider` refuses the wrong classifier. A field nobody enforces is a comment.
- `classifiers/registry.mjs` is the fourth provider and the second kind of non-forge: npm, PyPI, crates.io and a container registry in one data file. Two things it taught the engine: `rule.immutableKey` (serial only) names the string that makes two operations the same version, and `planWrites` refuses a plan carrying two of them before the registry has to - a duplicate publish costs a flagged account, not a retry. And a **subject may be declared per rule**, because one release spends from a token row, an account row and an address row; `sendPlan({ subjects })` takes a value per kind or a function handed the call, and a single `subject` is refused when the plan's calls disagree about the kind.
- A tag is a pointer and a digest is a fact: `PUT /v2/:name/manifests/latest` coalesces, `PUT /v2/:name/manifests/sha256:...` is serial and immutable. Same route shape, two classes - the path decides, not the method.

## Records
- `pipestruct receipt <trace.json>` (`src/records.mjs`) turns a trace into a `dhaupin/.this` **receipt** record: `{id, kind, subject, producer, at, payload, meta}`, closed at every level, with `id` and `payload.sha256` naming the hash of the trace file and `meta.moved` the same hash. `run --trace <file>` writes the trace the verb reads, so the pair works in one pass.
- `meta.action` is the **most severe** thing the run did (`drop` > `defer` > `degrade` > `merge` > `forward`), not the most frequent. A receipt that says `forward` for a run that dropped an event is a receipt that lies.
- A run is **three** records about one body: `receipt` (what happened), `origin` (what forged it: `forge`, `recipe`, `inputs`, `outputs`) and `recipe` (the pack manifest plus the engine version that read it). `receipt --pack` emits all three and refs the other two; without `--pack` a run is still a receipt, because a receipt without a recipe is evidence, not a repeatable build. The trace is an output in both - never an input.
- The tier ladder and the four `.this` states landed on the same four words independently (`local`, `private`, `staging`, `public`). Grants, escalations, `origin` and `recipe` are mappings in `docs/reference/records.md`, not code - do not claim them as shipped.
- `refuse` must be imported in any module that calls it: the `agent`/`agents` guards shipped a `ReferenceError` for a missing argument until the `receipt` test walked that path. A refusal path with no test is a path nobody has run.

## The WordPress host
- `ports/php/wordpress/` is the mu-plugin that proves the guide: `Throttle` on `parse_request`, `addr:` and `route:` subjects, exemptions with their reasons, and `get_num_queries()` in the refusal. It ships off (`PIPESTRUCT_GATE`), because a limiter that ships on takes a site down on the day it is installed.
- The hook table in `docs/guides/run-wordpress.md` is now measured, not asserted: 4 queries at `parse_request`, 10 at `template_redirect`, on stock WordPress 7.2 with one post. If the number moves, the table is wrong.
- It lives inside `ports/php/` and not in `adapters/`: `adapters/` is a JS layer with an `index.js` entry gate, and a host wiring is not a second implementation of the contract.

## Landing & docs
- Landing: https://pipestruct.creadev.org (Cloudflare Pages; `site/`, built by coreforge into `site/web/dist`; functions under `functions/`)
- Docs: docs.creadev.org/pipestruct (Jekyll + Pagefind + Freestruct via docs.yml)
- The normative contract page is `docs/reference/pipe-contract.md`. Keep it and `src/contract.mjs` in step; the page is what a third party reads before running the code.
- The landing is the coreforge shell, stamped into `site/` and pinned at 1.9.0 in `site/package.json`. The identity lives in `site/site.config.js`; `npm run sync` fans it out and `npm run sync:check` refuses a hand-edited derived file. The copy is site-owned (`site/web/src/pages/`, `site/web/src/shared/`), so `coreforge update` never overwrites it.
- `site/` is a *nested* site root: it carries no docs half (`docs.enabled: false`, the real docs are the rig above) and no shell lanes. `coreforge update --check` therefore lists `added:` lines for the files this stamp deliberately did not take - dependabot, `docs-deploy.yml`, `staging-ff-sync.yml`, `packs/`. Read them as intent, not as drift.
- `site/.github/workflows/site.yml` is a symlink to the real lane at the repo root (GitHub only runs workflows from there). It exists so `coreforge doctor`'s birth-gate can parse the lane that grades this tree; the other repo lanes are not the site's and stay out of that view.
- `npm run doctor` inside `site/` must be green (30 gates, including the tier-3 legs). `npm run check` is what `.github/workflows/site.yml` runs after the build, because the shipped gate reads the baked bytes.

## Sibling specs
- packstruct declares the manifest grammar and the entry profiles. pipestruct's entry shape is the `pipe` profile (draft: dhaupin/packstruct#147, SPEC v1.4.0 row 10). A change to `src/packs.mjs` or the `decide` contract is a change to a published profile, so check the row before moving a rule.
- railyard holds the name roster (`packs/public/family/family.json`). pipestruct is reserved there; a new pack id does not need a roster row, but a new *name* does.

## The port
- `ports/python/` and `ports/php/` are second and third implementations, held to receipt parity by `test/dialect.test.mjs` (which reads each port's `dialect.json`, runs its `parity` command and compares the receipts field for field) and to the case files by each port's own `conformance` run. `test/port.test.mjs` holds the Python port specifically. It runs only table packs (`spec/conformance/cases/*.json` whose `given.pack` is an object), and it reports module-pack cases as skipped. If you add a case, add it as a table or the port will fall behind and the parity test will say so.
- A fact a port needs belongs in `spec/SPEC.md`, not only in `src/`. Porting found two: the frame's reason strings, now section 4, and the merge flush order.
- A port declares its coverage in `ports/<language>/dialect.json` (`dialect: 1`): language, id in that family, prefix, the vocabulary address, the argv that runs its own suite, the modules it implements and does not, and the skip as a **rule** with a reason. `test/dialect.test.mjs` computes the predicted skip set from that rule and fails when the port's report disagrees.
- The port is not a layer. `packs`, `adapters`, `connectors`, `srv` and `services` are privilege tiers inside one engine; a port is a peer implementation with its own of each. `labs/dialects.md` records the argument, and `ports/README.md` carries the reading order a new language follows.

## Durability
- A count in memory is refunded by every restart. Quota lives in `src/ledger.mjs` (`--ledger <file>` on `run`), and it fails closed: an unreadable ledger refuses rather than starting at zero. The label is durable too: a traveler document (`src/traveler.mjs`, `--traveler <file>`) carries the registry inside it, so the same file makes the same tenant. Revocation reaches a running process through `watchTraveler` (`src/traveler.mjs`), which the frame calls before every decision; the interval is the honest bound. What is still local is `stop(id)`, which does not edit the document, so a second process keeps its handle until the file says otherwise.

## Gates
- `npm test` runs the suite, including the five properties.
- `npm run check` runs `node --check` over every source file.
- `npm run lint:packs` runs the manifest gate over the shipped packs.
- `npm run lint:docs` runs the docs gates (frontmatter, links, style, fiction signatures, Jekyll filters).
- `npx monoforge doctor .` must be green before a push. It fails on an unfilled factory slot, on an unset canon pin, and on a repo that still carries a stub where a fact belongs.
