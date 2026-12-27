### Changed
- **The shell is coreforge 1.11.0** (`package.json`, `web/package.json`): the update adds the `web` block (`mode: 'shell'`) and `build.postbuild`, ships the typography tokens and the Inter variable font both lanes preload. The generated `docs/apps.md` and `docs/packages.md` stay out: the first substitutes the site name for the `coreforge` CLI in its commands, and this is one package rather than a monorepo. `.github/workflows/docs-deploy.yml` stays out because the docs lane is `docs.yml`.
### Fixed
- **The refusal scan no longer reads a Jekyll filter as a code**: `docs/theme.md` names `relative_url`, which is a template filter rather than a refusal, so it is in the scanner's allow set.
