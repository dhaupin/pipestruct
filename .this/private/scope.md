# In scope

In scope for this tree:

- the engine (`src/`, `bin/`), the normative spec (`spec/`), the packs (`packs/public/`), the connectors and adapters, and the reference ports (`ports/`)
- the two published surfaces: the landing (`site.config.js` + `web/`) and the docs (`docs/`)
- the records the engine emits (`receipt`, `origin`, `recipe`), the schemas that describe them, and their tests

Out of scope, and owned elsewhere:

- the site shell itself (`coreforge`). A defect in the rig is a coreforge issue, and a fix lands on coreforge's `staging`, not here. This tree pins the shell in `package.json` so a build trusts the version the lockfile names.
- the sibling tools the family ships (`packstruct`, `poststruct`, `eyestruct`, `freestruct`). This tree runs them as devDependencies and reports a defect against the tool that owns it.
- a consumer's own pack contents. A pack under `packs/local/` is a consumer's, is not committed, and is not this tree's claim to make.
