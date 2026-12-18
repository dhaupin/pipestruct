# Changelog

All notable changes to pipestruct will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **A guides index** (`/guides`) and a `run it` entry in the site navigation. The four runbooks were reachable only by URL, which is a page nobody reads.
- **A refusal log in the PHP example** (`ReceiptLog`): only refusals are written, so a normal day writes nothing and a spike writes one line per request that was not served. `after()` stays pure and the caller appends. Over HTTP the tests assert the log is empty when every request was answered and holds exactly the refusals when they were not.
- **The pack surface is a gate, not a convention** (`src/surface.mjs`): a pack may import `pipestruct/contract` and `pipestruct/refusals` and nothing else. Host builtins, dependencies, every other module in `src/`, the package root entry, computed imports and the globals that reach past the frame (`process`, `globalThis`, `eval`, `new Function`, `fetch`, `XMLHttpRequest`, `WebSocket`, `createRequire`) are refused with `layer_capability`. Checked before the import in `loadPack`, before the spawn in `runWorker`, and reported by `lintPacks`. `spec/pack-surface.md` is the contract; the marker test proves the module never runs.
- **A documentation bug the gate found**: `docs/reference/writing-a-pack.md` taught packs to `import { decision } from 'pipestruct'`, which is the entire frame including the renderings. The example now imports `pipestruct/contract`, and the root entry is refused with the two subpaths named.
- **Runbooks**: `docs/guides/run-node`, `run-python`, `run-php` and `run-wordpress`. The WordPress page is the class table a WooCommerce site needs, including cart fragments, the Store API cart and heartbeat, and the rule that browsing and the cart never share a counter.
- **A real HTTP harness for the PHP throttle** (`ports/php/bin/serve.php`) and `test/php-http.test.mjs`: four workers, five simultaneous requests for one key, one call to the work, then a 429 with `Retry-After`, two route classes over one ledger, and a corrupt ledger refused rather than reset.
- **A bounded wait** (`waitMs`, 120ms default) so a request that arrives while the same key is in flight gets the answer instead of a 429. The deadline is the policy's, not the upstream's.
- **More than one subject per request**: `before()` takes a list, so a session window and an address window both apply and the strictest wins.
- **The front page's usage block** is no longer a placeholder: it carries commands that run, and the exit codes are stated as part of the contract.
- **A durable, keyed ledger in the PHP port** (`ports/php/src/ledger.php`, schema 2): windows per subject and claims per key, so a per-request throttle counts across requests. The lock is a separate file so the document can be replaced by a rename; corruption refuses with `ledger_corrupt` instead of starting at zero; a file that did not exist is fresh, an empty file that did is not.
- **`ports/php/examples/throttle.php`**: the request lifecycle in three phases (`before` decides, `during` acts, `after` observes), with leading-edge debounce (one call per key, the rest served or refused) and a window that drops with `Retry-After`. `labs/throttle.md` records why. Ten concurrent PHP processes against one ledger are tested to spend exactly the limit.
- **A PHP port** (`ports/php/`, `php.reference`): PHP 8, `require_once()` and no autoloader, no daemon, because the case it exists for is a request-scoped throttle inside somebody else's shared hosting. It passes the same seven table cases, skips the same six module packs by the same declared rule, carries the same 69-code vocabulary with the `unregistered_code` probe, and matches this engine's receipts field for field through `php bin/parity.php`.
- **`parity` in the dialect manifest**, so receipt parity is a property of every port rather than a Python-only test: `test/dialect.test.mjs` runs one demo pack through this engine and through each port and compares all ten receipt fields.
- **`replay` reaches a foreign child.** The same `worker.json` dispatch, and `mode: 'simulate'` now travels through the wire instead of being dropped, so a replayed trace from another language says it was a replay.
- **`worker.json`**, so a foreign decider is reachable from the CLI: `pipestruct run --pack <dir>` dispatches to the child named there, `pack.json` still names the pipe so the registry gate and the id check are unchanged, and `command` is argv rather than a shell string. Named limit: the pack gate still requires `entry`, so a *shipped* pack needs a JavaScript entry until packstruct settles the question.
- **`worker: 1`, the wire for a pack written in another language** (`spec/worker.md`). JSON Lines: one `init` gate (role, permissions, `worker: 1`), one `event` per event, then EOF; the child answers `ready`, one `decided` per event, or `refused`. The parent validates the verdict and action against the vocabulary, checks the announced id and wire version, and settles everything consequential itself. `runForeignWorker` takes any executable, and `ports/python/pipestruct/worker.py` is a second child; `test/worker-wire.test.mjs` proves a Python-decided run produces the same receipts as an in-process one.
- **A dialect manifest per port.** `ports/<language>/dialect.json` (`dialect: 1`) states the language, an id in that family, the prefix, the vocabulary address, the argv that runs the port's suite, the modules implemented, the modules not, and the skip as a **rule** plus a reason. `test/dialect.test.mjs` computes the predicted skip set from the rule and fails when the report disagrees, when a claimed module has no file, when the id does not start with the language, or when the prefix differs from the spec.
- **A checked vocabulary.** The port's conformance report carries a `vocabulary` block: the source file, the number of codes, any unregistered code, and a probe proving that an invented code comes back as `unregistered_code` rather than travelling to a caller. A port that hardcoded a subset reports a shorter count, and the dialect test compares it with the file.
- **Revocation that reaches a running process.** `watchTraveler({ traveler, path })` returns a guard that the frame calls before every decision. It re-reads the traveler document when the file changed and refuses `pipestruct_revoked` when it says revoked, `pipestruct_not_granted` when it takes a permission away, and `pipestruct_revoked` when it renames the traveler. The run stops at the next decision rather than at the next restart, and the interval is the honest bound.
- `spec/SPEC.md`: the pipe profile contract, version 1. Every normative row cites the engine that holds it, so the spec tags what the code does rather than what it intends. It is the authoritative module-shape contract for the `pipe` profile that packstruct SPEC section 3 declares, which is what unblocks a pypi or a crates port.
- `spec/trace.md`: the trace record, the three postures and the four tiers, with the rule that a tier never widens silently and the limit that an audit is evidence about decisions and not proof about effects.
- `spec/conformance/cases/` and `test/conformance.test.mjs`: the spec as executable cases, run against this engine. The first run found a hole: a decider returning a raw object bypassed the vocabulary, so `unknown_verdict` was never thrown in process. It is now checked at the boundary every decider crosses.
- Pacing in the dial path. `runPipe` takes a `pace` lever, and a dialing rendering asks it before it spends the budget, so a call that never happens costs nothing. An empty bucket defers with the reason `paced, no token`. The frame still never sleeps and never retries.
- `examples/github-forge`: the whole path in one file. The connector shapes the request, the bucket paces it, a pipe decides, and `flush` is the only part that touches a socket.
- `attribution` on every receipt and every trace plan: consumer, capability, budget line and what remained. `audit` treats a forward without one as a LEAKED finding, so the rule in `labs/TASKS.md` is now enforced rather than written down.
- `scripts/check-refusals.cjs`: the docs gate fails when a page names a refusal code the registry does not carry, in either the key or the wire form. `pipestruct_` is the wire prefix and the key is what the engine throws, which is now stated in the spec.
- `test/pace.test.mjs` and `test/attribution.test.mjs`. The GitHub connector, which shapes every outgoing request, had no behavioural test; it has eight now.

- `src/layers.mjs`: the five extension layers and the authority each one grants. A pack may not dial, read a file or schedule; a connector may dial and nothing else; a service may hold state and a clock but not dial; `srv/` owns the process. The gate reads a contribution's source and never imports it, so a hostile module cannot run during the check.
- `pipestruct layers <root>`: the layer gate, plus `lint:layers` in `prepublishOnly`. Refusals are `unknown_layer`, `missing_layer`, `layer_capability`, `service_unmanaged` and `missing_entry`.
- `services/`: the layer for things that stay alive between forwards, with `services/token-bucket` as the reference. A service declares a tier and exports `start` and `stop`, and one that cannot stop is refused.
- `adapters/this-record` and `connectors/github-rest`: one example of each required layer, so the shape is a file rather than a paragraph.
- `srv/http`: the serving frame. It binds, routes health and one route per provisioned pipe, and writes the baseline security headers on every response.
- `packs/public/pipe-header-policy`: the browser boundary as a pipe. Baseline headers, a CSP for an HTML response that has none, and a refusal for wildcard origin with credentials.
- `src/worker.mjs` and `src/worker-child.mjs`: a pack can run out of process. The registry gate runs before the process exists, the child is initialized with a role and a rule set it checks before importing anything, and the child receives events and nothing else. The core settles what comes back and refuses a decision outside the vocabulary. This is a capability boundary, not a memory sandbox, and the docs say so.
- `runPipe` takes a `decider`, so `decide` is the one pluggable step and everything after it stays in the core.
- `lintCore` and `pipestruct core`: the core may not import any layer. Both directions of the layer boundary are now checked rather than described.
- `src/mash.mjs`: mashing. Several packs over one event stream, strictest decision wins, so composition can tighten a policy and never relax it. A mash is granted by its members rather than by an id of its own, so it cannot hide a pack the registry never approved.
- Provenance is not a permission. `test/provenance.test.mjs` pins it: a pack written outside this repository runs, is refused and is mashed identically to one shipped here.
- A pack may carry hooks. `pack.json` declares a point by export name, `loadPack` binds it from the module, and the harness runs it scoped to that pack's own runs. A declared hook the module does not export is `hook_capability` at load; a hook that returns a value is `hook_rewrite`; an unknown point is `unknown_hook` in the manifest gate.
- `docs/reference/writing-a-pack.md`: the lowest rung. Three files, no other layer, and what a pack has to ask the frame for instead.
- `src/fabric.mjs` schemas: a shape is loaded by the operator and a contribution is validated against it. `schema`, `validate`, and `load` for a whole registry document. An unregistered schema is a refusal rather than a skip, and a shipped registry cannot arrive with a grant the vocabulary forbids.
- `pipestruct stage publish before` now validates every shipped manifest against `pack/1`, so the gate the repo ships is the gate the repo passes.
- The shipped docs no longer name a particular consumer. The engine is described as a broker of levels, and the worked example is one example rather than the shape.
- `src/stages.mjs`: nine stages, being before, during and after around `ci`, `publish` and `request`. A `before` may decide, a `during` may decide and dial, an `after` may only observe, and a required step that never ran is `stage_incomplete`. A step returns nothing, the same rule as a hook. A stage that both decides and dials is run by a cast of travelers, one per layer, because no layer holds both.
- `pipestruct stage <lifecycle> <phase>`: the publish gate, and `prepublishOnly` now publishes through it.
- `docs/reference/stages.md`: the nine, the cast, and what a stage is not.
- `src/fabric.mjs`: the global registry. Objects with a kind, groups that compose, six permissions, and travelers that are initialized rather than assumed. A traveler's authority is its groups intersected with what its layer may ever hold, `admin` is in no layer, a wildcard grant is refused, and `stop` revokes a live handle. `runPipe` takes a fabric and a traveler together, so under a registry a pipe with no traveler does not run.
- `docs/reference/registry.md`: the four nouns, the three sizes (a gate, a firewall, a mesh), and the honest limits: not an identity provider, not a sandbox, not persistent.
- `src/hooks.mjs`: the frame is extensible at four named points, gated by a registry. A hook observes and may veto with a refusal, and it returns nothing, because a return value is how a rewrite starts. Points are `beforeDecide`, `afterDecide`, `afterForward` and `onRefusal`, and the last one may only observe so a hook cannot replace the reason a call was stopped. Refusals are `unknown_hook`, `hook_capability`, `hook_rewrite`, `hook_capacity`, `duplicate_hook` and `hook_failed`.
- `docs/reference/hooks.md`: the four points, the invariant, and the line between a hook and a pack.
- `docs/reference/what-it-is.md`: the five roles named, with the mechanism behind each, the limit of each, and the rule that the policy is extensible while the frame is not. Two words are marked as not yet earned: the router has no upstream table, and the classifier does not read content.
- `packs/public/pipe-secret-scan`: a payload carrying a credential shape is refused before it reaches the network or a history. The refusal names the pattern and the path and never the value, and a payload that cannot be scanned inside the depth and node bounds is refused rather than passed.
- Scaffold stamped by monoforge from the proven template blocks (docs system, workflows, release ladder, gate scripts).
- `src/contract.mjs`: the decision dialect. Four verdicts plus the two honest non-verdicts, and a receipt for every decision.
- `src/levers.mjs`: the four pure levers, being budget, coalesce, squash and pace. No sockets, no clock, no state.
- `src/harness.mjs`: one pipe over a list of events, with the write-ahead trace and the receipt chain.
- `src/renderings.mjs`: virtual, file, srv and the armed pair (http, forge). A non-virtual rendering refuses without a key.
- `src/trace.mjs`: the three postures. Write ahead, replay against the virtual rendering, and audit offline against the five properties.
- `src/registry.mjs`: provisioned pipe instances with their own budget, queue, state and trace, plus revoke.
- `src/tiers.mjs`: the four disclosure tiers, with `staging` bound to the virtual rendering.
- `src/lint.mjs` and `bin/cli.mjs`: the verb table, CLI first.
- Four packs: `pipe-conditional-cache`, `pipe-write-coalesce`, `pipe-tree-squash`, `pipe-mutative-pace`.
- `spec/refusals.json` with a registry that refuses to emit an unregistered code.
- `test/`: 64 tests, including the five properties as a battery where each test asserts the failure it forbids, and a negative fixture pair for the manifest gate.
- `docs/reference/pipe-contract.md`: the host-owned authority on the pipe shape, the operation classes, the verdicts, the five properties, the trace and the tiers.
- `models/public/pipestruct/`: the brain, being identity, goals, architecture, boundaries, errors and lessons.
- `examples/dotthis-consumer/`: a first consumer of `dhaupin/.this`. It reads a tree, maps the four states onto the four tiers, classifies each kind as a value (mergeable) or an event (serial), refuses a blessed record that points into `staging` (rule 7), and refuses a record of an undeclared kind.

### Added
- **A Python port that runs the same cases.** `ports/python/` implements the decision vocabulary, the settle order, the receipt, the `trace: 1` record, the refusal file, table packs, the non-dialing renderings and the durable budget, in the standard library only. `python3 -m pipestruct conformance` runs `spec/conformance/cases/` and reports the cases that name a JavaScript pack as **skipped**, never as passed. `test/port.test.mjs` runs it in CI and compares one full run against this engine receipt for receipt, `attribution` and `at` included.
- **A traveler document, so a receipt can name a tenant across a restart.** `src/traveler.mjs` (`traveler: 1`) carries the id, the layer, the groups and the registry the groups are read against, because two files that must agree are two files that can disagree. `run --traveler <file>` runs under it. A missing document refuses as `pipestruct_traveler_missing`, an unreadable one as `pipestruct_traveler_corrupt`, and a revoked one as `pipestruct_revoked` at load - before anything decides.
- **`docs/reference/worked-example.md`**: a run of the shipped `pipe-write-coalesce` pack, four events in and two calls out, with the receipt table, one receipt explained field by field, and the same run at `--budget 1` where the coalesced write is deferred by name instead of dropped.
- **A conformance case can name its pack as data.** `src/table.mjs` adds `packFromTable`, and `spec/conformance/cases/table-pack-is-language-neutral.json` uses it. The old cases named JavaScript modules, so only an engine that imports JavaScript could run them, which made the contract a description of one language. A table rule names event fields and primitives and matches on equality; a rule carries exactly one of `then` or `refuse`, and an unmatched event answers `HELD`/`forward` with `no rule matched`. SPEC section 9 states the form and section 10's second-implementation row now says the cases no longer block a port.
- **A budget that survives a restart.** `src/ledger.mjs` adds `createFileLedger` and `createLedgerBudget`, and `pipestruct run` takes `--ledger <file>`. A count in memory is refunded by every restart, which makes crashing the cheapest way to buy more calls than you paid for; a ledger that cannot be read refuses as `pipestruct_ledger_corrupt` rather than starting at zero, a spend is written before it is counted (`pipestruct_ledger_unwritable`), and the write is a temp file and a rename so a crash mid-write leaves the previous count. Nine tests in `test/ledger.test.mjs`, including two separate CLI processes sharing one quota.

### Changed
- **The frame's own reason strings are normative** (SPEC section 4). `budget exhausted, deferred`, `paced, no token`, `coalesced <n> writes of <key>` and `squashed <n> writes of <key>` were only in `src/harness.mjs`, which meant a port had to read JavaScript to learn a string a receipt depends on.
- **Seven table-based conformance cases** cover the obligations a port has to meet: the verdict vocabulary, the action vocabulary, the budget defer's exact words, a refusal rule's code, a drop that sends nothing, the merge flush order, and the staging tier refusing to dial.
- Two refusal codes for the traveler document (`traveler_missing`, `traveler_corrupt`), now 69.

### Fixed
- `request/before` carried `dial`, so a request gate could act before it decided. The phase rule is now the same for all three lifecycles: a `before` decides and refuses, a `during` acts and dials, an `after` only observes. `test/stages.test.mjs` asserts the rule over the matrix, so the table cannot drift from it again.
- A forward wrote two receipts, one in the loop and one from the settle path, so the first event answered for the second in the receipt chain.
- The squash flush read `squash(events)[0]` from an object, so any squash mode pipe forwarded `undefined`.
- A replay wrote `live` into its own trace record, which was a lie in the one field whose job is to prevent one. It writes `simulate`.
- The loader did not check that a pack's entry answers to the name the registry granted. It does, in process and in the sandbox.
- `staging` refused a local file write. The invariant is that `staging` never dials, so the refusal code is now `staging_dials` and it fires on `http` and `forge` only.

### Changed
- The last-write-wins audit rule now checks the surviving effect rather than the count of forwards, so a named exemption (a force push) is legal policy rather than a finding.
- The manifest gate walks a tiered packs tree instead of one flat level, so `packs/public/<pack>` is found without a special case.

## [0.1.0] - 2026-12-17

### Notes
- 0.9.x is the manual npm release ladder; publish.yml refuses 0.x.
- 1.0.0 flips OIDC trusted publishing.
