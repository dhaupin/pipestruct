# DEPLOY.md - pipestruct release runbook

pipestruct is an npm tool. Deploy = publish. The ladder follows the proven fleet convention:

**Status (2026-12-21):** 0.9.0 is published on npm and released at `v0.9.0` (`9fe2d7d`). The trusted publisher is configured for `publish.yml`, so the next cut, 1.0.0, goes over OIDC with provenance.

1. **0.9.x is manual.** While the major is 0.x, publish by hand (`npm publish`). The tag lane finds the version already served and skips the registry step, then cuts the GitHub release.

## The first publish (0.9.x, manual, done 2026-12-21)

The order is load bearing: the manual publish creates the package, and only then can npmjs.com map it to this repository for trusted publishing at 1.0.0. A tag pushed before the manual publish runs the OIDC lane against a package that has no trusted publisher yet.

1. On the release commit with a clean tree, run `npm test`, `npm run version:check` and `npm pack --dry-run`.
2. `npm login` as the owner of the `pipestruct` name, then `npm publish`. The package is unscoped, so it publishes public by default, and `prepublishOnly` runs the battery plus the `publish/before` stage.
3. `git tag v0.9.0 && git push origin v0.9.0`. The tag lane's publish job finds the version already on the registry and skips it, then cuts the GitHub release from the `[0.9.0]` section and attaches the tarball it packed.
4. Flip the `announcing-v0.9.0` row in `docs/discussions/index.md` from "draft, not on npm yet" to the publish date.
5. On npmjs.com, under the package's Settings, add this repository as a trusted publisher (GitHub Actions, workflow `publish.yml`). That mapping is what lets the 1.0.0 tag publish over OIDC with no token. Done 2026-12-21 for this repository.

The tag lane's `verify` job runs `coreforge verify-release --npm`, which requires provenance attestations. A manual token publish cannot carry them, because provenance comes from the OIDC trusted-publishing exchange. That makes the `verify` job red on a 0.x manual cut even when the registry, the served tarball and the GitHub asset all agree. The fix belongs in coreforge (provenance optional for a 0.x manual cut); do not move the release tag to chase it.

## The trifecta audit (run before every tag)

One walk over four artifacts, receipts over vibes (monoforge#10). Each member is checked against what the tree ACTUALLY does, not what a prior cut said:

1. **README** - usage lines match the real bin dispatch (no phantom flags), the status line describes what is live, surfaces link docs/npm/workshop.
2. **AGENTS.md** - the agent's first read: where things live, the battery/lane workflow file names, the receipt inventory an agent may cite.
3. **Deploy lanes** - the `.github/workflows/*.yml` set: deploy env still matches what README/DEPLOY claim, each lane discoverable from AGENTS.md.
4. **CHANGELOG** - keep-a-changelog discipline: one type heading per section, `[Unreleased]` carries only REAL futures.

The walk is not done until every catch is commissioned in the same session (a battery leg, a doc fix, or a named docket row) - the walk-exit rule in AGENTS.md.

## Release atomicity (ruled 2026-10-24 on crashtest#20)

- CHANGELOG `[Unreleased]` flips to the dated version header in the same commit that carries the tag.
- Never mint a patch version for a docs-only change. Prefer retagging that same commit.

## Ladder to automated publishes

1. Bump `package.json` + `CHANGELOG.md` to 1.0.0 (Unreleased, then dated).
2. `npm test` + `npm pack --dry-run` locally. Tag `v1.0.0`, push.
3. `publish.yml` is rendered, not hand-written: `release.publishers` in `site.config.js` is the declaration, `coreforge publish declare` writes the lane, and `coreforge publish declare --check` refuses one that has drifted (a hand edit is lost on the next declare). On a `v*` tag - or `workflow_dispatch` with `mode: dry-run | verify-only` - it runs the gate (tag == packaged version; `private: true` refused by name; a 0.x ref refused because this tree declares `refuseZero`), packs the tarball, publishes over OIDC trusted publishing with no token secret (`id-token: write`, npm >= 11.5.1, skipping a version the registry already serves), cuts the GH release from the CHANGELOG section and attaches that same tarball, then verifies the registry and the release against what is served.

## Phone publish lane (a zip on a phone, published from Termux)

`npm run ship` is `scripts/ship-from-download.cjs`, copied as-is from the family shell (it has no repo imports). A GitHub zip carries no `.git` and no `node_modules`, and `/storage/emulated` is a FUSE mount that refuses symlinks, so installs and publishes happen in the Termux home:

```bash
NPM_TOKEN=<token> npm run ship -- \
  --target /storage/emulated/0/Download/pipestruct-main/pipestruct-main \
  --root ~/web/pipestruct-main            [--dry-run] [--clean]
```

It refuses a tree that is not a readable npm package, a root that is shared storage or non-empty, and a missing token, each by name. The token is expanded from the env at publish time into a one-line `.npmrc` that is unlinked afterwards, so it never lands in a file, in `ps`, or in the log. `--dry-run` stops after `npm publish --dry-run`; `--clean` removes the staged root after the run.

The lane runs the repo's own `prepublishOnly`, which runs the full battery, so Termux needs Node 20 or newer, PHP 8 and `python3` (`pkg install nodejs-lts php python`). Without them the gate fails inside `npm test` before npm sees a publish. `test/ship.test.mjs` drives every refusal offline, and the lane was walked end to end from a `git archive` tree before the 0.9.0 cut.

## Landing site (Cloudflare Pages, https://pipestruct.creadev.org)

- The landing is the coreforge shell in the family layout: `site.config.js` at the repo root, the app in `web/`, the build product in `web/dist`. `wrangler.toml` pins `pages_build_output_dir = "web/dist"` for a direct `wrangler pages deploy`.
- A Git-integrated project reads its build settings from the dashboard, not from `wrangler.toml`: **root `/`**, **build `npm install && npm run build`**, **output `web/dist`**. The shell comes from the devDependency pin in the root `package.json`, so the deploy trusts the version the lockfile names.
- The docs are a separate surface (`docs.creadev.org/pipestruct`, below), not copied into the landing. The landing links to them, and the two halves read one `site.config.js`.
- `.github/workflows/site.yml` is the landing's lane: `sync:check`, the build, then `coreforge check` (which reads the bytes the build produced and now grades the docs rig too, because `docs.enabled: true`), then `npm run lint:docs` for this repo's own docs gates.
- `functions/api/health.js`: `GET /api/health` canary ships ready.
- `.github/workflows/structs.yml` is the sibling lane: `packstruct lint packs --deep` (the `/packs` contract), the build, `poststruct web/dist` (audit what shipped), and `eyestruct gate` (a committed capture in `labs/.eyes/` with no ledger row is drift).

## Docs site (GitHub Pages via Actions, docs.creadev.org/pipestruct)

- `.github/workflows/docs-deploy.yml`: the thin caller of freestruct's docs lane. It runs `coreforge sync --check` first, then Jekyll, `freestruct --strict` (basePath-aware), `pagefind` from the proven musl tarball, and the official artifact deploy. It builds on pull requests and deploys only from `main`. First run needs the Pages source set to "GitHub Actions" in repo settings.
- The rig is the shell's: `docs/_layouts/default.html` and `docs/_includes/apps-menu.html` come from coreforge, the theme CSS is projected from the theme pack by `npm run sync`, and the sidebar is `docs/_data/nav.yml`. Do not hand-edit a synced file: `npm run sync:check` refuses the drift. The pages this repo owns are `docs/index.md`, `docs/guides/`, `docs/reference/`, `docs/discussions/` and `docs/search.md`.
- Release posts: one `docs/discussions/announcing-vX.Y.Z.md` per released version, listed in `docs/discussions/index.md`. The post is drafted against the published version, so a version that is not on npm yet is marked as a draft in that index.
