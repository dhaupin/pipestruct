# DEPLOY.md - pipestruct release runbook

pipestruct is an npm tool. Deploy = publish. The ladder follows the proven fleet convention:

1. **0.9.x is manual.** While the major is 0.x, publish by hand (`npm publish`). The workflow refuses 0.x versions.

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
3. publish.yml: tags `v*` + `workflow_dispatch`, idempotent already-published check (`npm view pipestruct@<version>`), `npm test`, provenance publish (`id-token: write`). Refuses 0.x refs.

## Landing site (Cloudflare Pages, https://pipestruct.creadev.org)

- The landing is the coreforge shell in the family layout: `site.config.js` at the repo root, the app in `web/`, the build product in `web/dist`. `wrangler.toml` pins `pages_build_output_dir = "web/dist"` for a direct `wrangler pages deploy`.
- A Git-integrated project reads its build settings from the dashboard, not from `wrangler.toml`: **root `/`**, **build `npm install && npm run build`**, **output `web/dist`**. The shell comes from the devDependency pin in the root `package.json`, so the deploy trusts the version the lockfile names.
- The docs are a separate surface (`docs.creadev.org/pipestruct`, below), not copied into the landing. The landing links to them; `docs.enabled: false` keeps `coreforge sync` from writing a second docs tree.
- `.github/workflows/site.yml` is the landing's lane: `sync:check`, the build, then `coreforge check` (which reads the bytes the build produced), then `npm run lint:docs` for the docs rig.
- `functions/api/health.js`: `GET /api/health` canary ships ready.

## Docs site (GitHub Pages via Actions, docs.creadev.org/pipestruct)

- `.github/workflows/docs.yml`: docs-truth gates first (the six ported checkers), Jekyll, `freestruct --strict` (basePath-aware), `pagefind` from the proven musl tarball, official artifact deploy. First run needs the Pages source set to "GitHub Actions" in repo settings.
