# AGENTS.md - pipestruct

## Identity
- **Name:** pipestruct (the transport layer for agents that talk to forges)
- **Repo:** dhaupin/pipestruct
- **Core law:** A pipe never dials unless its key is armed, and a throttle that stops everything proves nothing. Both halves are load bearing: the first is the safety invariant, the second is the reason the product exists, because a pipe that refuses all traffic is indistinguishable from an outage.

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
- 0.1.0 is unreleased and unpublished. The ladder is 0.9.x for a manual npm release, then 1.0.0, which flips OIDC trusted publishing; `publish.yml` refuses 0.x versions at the gate.
- CHANGELOG.md is Keep-a-Changelog. The `[Unreleased]` section is staged content: it flips to the dated version header in the same commit that carries the tag. Never mint a patch version for a docs-only change.

## Landing & docs
- Landing: https://pipestruct.creadev.org (Cloudflare Pages; functions under `functions/`)
- Docs: docs.creadev.org/pipestruct (Jekyll + Pagefind + Freestruct via docs.yml)
- The normative contract page is `docs/reference/pipe-contract.md`. Keep it and `src/contract.mjs` in step; the page is what a third party reads before running the code.

## Sibling specs
- packstruct declares the manifest grammar and the entry profiles. pipestruct's entry shape is the `pipe` profile (draft: dhaupin/packstruct#147, SPEC v1.4.0 row 10). A change to `src/packs.mjs` or the `decide` contract is a change to a published profile, so check the row before moving a rule.
- railyard holds the name roster (`packs/public/family/family.json`). pipestruct is reserved there; a new pack id does not need a roster row, but a new *name* does.

## The port
- `ports/python/` is a second implementation held to receipt parity by `test/port.test.mjs`. It runs only table packs (`spec/conformance/cases/*.json` whose `given.pack` is an object), and it reports module-pack cases as skipped. If you add a case, add it as a table or the port will fall behind and the parity test will say so.
- A fact a port needs belongs in `spec/SPEC.md`, not only in `src/`. Porting found two: the frame's reason strings, now section 4, and the merge flush order.
- A port declares its coverage in `ports/<language>/dialect.json` (`dialect: 1`): language, id in that family, prefix, the vocabulary address, the argv that runs its own suite, the modules it implements and does not, and the skip as a **rule** with a reason. `test/dialect.test.mjs` computes the predicted skip set from that rule and fails when the port's report disagrees.
- The port is not a layer. `packs`, `adapters`, `connectors`, `srv` and `services` are privilege tiers inside one engine; a port is a peer implementation with its own of each. `labs/dialects.md` records the argument, and `ports/README.md` carries the reading order a new language follows.

## Durability
- A count in memory is refunded by every restart. Quota lives in `src/ledger.mjs` (`--ledger <file>` on `run`), and it fails closed: an unreadable ledger refuses rather than starting at zero. The label is durable too: a traveler document (`src/traveler.mjs`, `--traveler <file>`) carries the registry inside it, so the same file makes the same tenant. Revocation is still local to a process.

## Gates
- `npm test` runs the suite, including the five properties.
- `npm run check` runs `node --check` over every source file.
- `npm run lint:packs` runs the manifest gate over the shipped packs.
- `npm run lint:docs` runs the docs gates (frontmatter, links, style, fiction signatures, Jekyll filters).
- `npx monoforge doctor .` must be green before a push. It fails on an unfilled factory slot, on an unset canon pin, and on a repo that still carries a stub where a fact belongs.
