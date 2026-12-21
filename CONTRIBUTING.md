# Contributing to pipestruct

The core law is two sentences, and both halves are load bearing: a pipe never dials unless its key is armed, and a throttle that stops everything proves nothing. A change that relaxes either one is a design conversation, not a pull request.

Read [AGENTS.md](AGENTS.md) before touching anything. It is the map: where things live, the settled calls, the gates, and the release ladder. This page is the short version for a contributor.

## Setup

Node 20 or newer. The package has zero runtime dependencies.

```bash
npm ci
npm test
npm run check
npm run lint:docs
npm run lint:packs
npx coreforge doctor .
```

The battery includes the Python and PHP ports, so a full local run also wants `python3` and PHP 8. A change to an engine rule needs the same change in both ports or a named skip in the dialect manifest; `test/dialect.test.mjs` holds the parity.

## The shape of a change

- **One change per pull request.** Branch from `staging`, keep the diff small, and let the title say what shipped.
- **A test first.** The failing test is the design. `npm test` runs `test/*.test.mjs`; a fixture under `test/fixtures/` is not a suite. A refusal path with no test is a path nobody has run.
- **A changelog entry is a file.** Add `changelog.d/<pr>-<slug>.md` with a `### <type>` heading and at least one `- ` bullet. Never write a bullet under `[Unreleased]`; two branches that both append there conflict on the server. `npm run lint:changelog` refuses a fragment with no type, no bullet, or a name that is not lowercase. `npm run version:set <semver>` folds the fragments into the section it dates.
- **Docs in the same commit as the behavior.** The reference page the change makes true is part of the change. The normative contract page is `docs/reference/pipe-contract.md`; keep it and `src/contract.mjs` in step.
- **A new refusal code is a registered code.** Add it to `spec/refusals.json` in the same commit. The vocabulary is closed; an unregistered code is itself a refusal.
- **A new provider is a data file.** `classifiers/` holds one provider per service. The engine does not learn a secret, and a provider is a rule list, not a branch in `src/classify.mjs`.

## The gates before a push

| command | what it refuses |
| --- | --- |
| `npm test` | the suite, including the five properties and the port parity |
| `npm run check` | a syntax error in any source file |
| `npm run lint:packs` | a manifest that does not conform to the packstruct spec |
| `npm run lint:docs` | a broken docs link, frontmatter, voice rule, or unregistered refusal code |
| `npm run lint:changelog` | a malformed fragment or a released section with no type |
| `npm run version:check` | a tree where the version copies disagree |
| `npm run sync:check` | a hand edit to a generated file |
| `npx coreforge doctor .` | an unfilled factory slot, an unset pin, or a stub where a fact belongs |

`npm run lint:core` and `npm run lint:layers` hold the dependency direction: the core imports no layer, and a layer imports only what its level grants.

## The voice

Prose is plain and declarative, with no em dashes, no en dashes and no AI-cliche constructions. Use hyphens in compounds. The docs style gate enforces the dash and the table shape; `scripts/unwrap-prose.cjs` joins hard-wrapped prose without touching frontmatter, fences, code, tables or headings. Do not hard-wrap at a fixed column.

## Promotion

Promote `staging` to `main` with a merge commit, never a squash. `staging-ff-sync` keeps `staging` a fast-forward mirror of `main`; a squash leaves it un-FF-able and the branch rule refuses the repair push. After a promotion, `git fetch origin staging && git rebase origin/staging` before pushing, because the workflow moved `staging` under you.

## Security

Do not report a vulnerability in a public issue. [SECURITY.md](SECURITY.md) has the scope and the private channel.

## License

By contributing, you agree that your contribution is licensed under the MIT license in [LICENSE](LICENSE).
