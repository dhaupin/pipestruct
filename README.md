# pipestruct 1.0.0

**Landing:** [pipestruct.creadev.org](https://pipestruct.creadev.org) | **Docs:** [docs.creadev.org/pipestruct](https://docs.creadev.org/pipestruct) | **npm:** [npmjs.com/package/pipestruct](https://www.npmjs.com/package/pipestruct) | **Creadev:** [creadev.org](https://creadev.org)

An engine for extensions that need to do dangerous things safely.

The pattern is the one a phone uses to hand an app a privileged call without handing it root: the app asks, the broker holds the privilege, checks the grant, does the dangerous part, and tells the app what happened. Here the frame holds the credential and the socket, the registry says which extension may ask for what, and every answer is a receipt you can read later.

Most extensions are a pack, and a pack is three files: a manifest per the [packstruct](https://github.com/dhaupin/packstruct) spec, a pipe, and a README that states the rule. You do not need to write an adapter, a connector, a server or a service. Packs live in `packs/public`, declare their tier, and may carry hooks, so a pack is where most policy and most observation ends up. How to write one is in [writing a pack](./docs/reference/writing-a-pack.md).

Build on it at any size. A gate that refuses a bad payload. A firewall with an egress bound to one repository. A mesh where each tenant has its own pipes, credentials and repositories and cannot reach the next tenant's. One registry, one contract, three sizes.

Extensions do not get privilege. They get **access to a level** of the frame: routing, egress, scheduling, state, a port. Each level is a layer, each layer has a fixed capability, and the registry decides who holds which level over which object. That is what makes it safe to accept an extension from someone you have never met.

The frame is extensible at four named hook points and the policy at five layers, and neither can rewrite the record. What each part is, and the limit of each, is in [what it is](./docs/reference/what-it-is.md). Why it exists, and what it does not cover yet, is in [labs/why.md](./labs/why.md).

## Get it

```bash
npm install pipestruct
npx pipestruct@0.9.0 --help
```

`pipestruct` is on npm. The landing says what it is and who it is for; the docs carry the guides, the normative contract and the reference pages. Both are linked at the top of this file.

## What this shipping skeleton provides

A request goes from A to B through a declared channel, and the channel carries the policy. This repository ships the harness that owns those decisions, six packs that exercise it, and two gates that refuse a policy or an extension which breaks the contract.

It is a mitigation layer and a CI frame before it is anything else. The extensions it is built for are security and QoS: a header policy a consumer cannot forget, a credential stripped before it leaves, a response refused because its CORS pair cannot work, a burst held because the forge will ban it.

- **The four levers**, being budget, coalesce, squash and pace. They are pure functions over a fixed list of events, so a property can be tested without a clock and without a socket.
- **The five renderings**: `virtual`, `file`, `srv`, `http` and `forge`. The first three never dial. The last two refuse while unarmed, and refuse again when armed without an injected transport, so nothing in this repository can reach the network by accident.
- **The write-ahead trace** and its three postures. `audit` reads a recorded trace offline and checks the five properties. `replay` re-runs the recorded decisions against the virtual rendering, so a run is reproducible without spending a call.
- **A fan-out receipt**: one named action over many tool calls. `pipestruct fanout --action <id> <trace.json>...` writes a `.this` `fanout` record whose body names every attempt by the hash of its trace, and whose action is the most severe any attempt reached, so forty tool calls for one answer are one action to an auditor.
- **Provisioned instances** with their own budget, queue, state, key and trace. Isolation is checked rather than assumed, and revocation destroys the key and the state in one step.
- **The four tiers**: `local`, `private`, `staging` and `public`. A tier never widens without a grant, and `staging` publishes its receipts while being unable to dial.
- **A closed refusal registry.** Every refusal is a registered code, and an unregistered code is itself a refusal, so a typo cannot become a logged finding.
- **The SPEC v1 manifest gate**, which walks a tiered packs tree and exits non-zero on a broken manifest.
- **Nine stages**: before, during and after around CI, a publish and a request. A `before` may refuse, a `during` may act, an `after` may only observe. A gate that skips a required step is refused, and this repository publishes through its own `publish/before` stage.
- **A global registry** of objects, groups, permissions, travelers and schemas. Nothing runs under it without a traveler, a traveler holds a permission and an object together, its layer caps what it may ever hold, and `admin` belongs to no layer. A schema is loaded by the operator before any manifest is read, so an extension is checked against a shape it did not get to write, and the publish gate validates every shipped manifest against one.
- **Four hook points** on the frame itself, being `beforeDecide`, `afterDecide`, `afterForward` and `onRefusal`. A hook observes and may veto; it returns nothing, because a return value is how a rewrite starts. The registry is the gate: a named point, a declared capability, a bounded count, no duplicates.
- **Mashing**, being several packs over one event stream with the strictest decision winning, so adding a pack to a mash can tighten a policy and never relax it. A mash is granted by its members, so it cannot hide one.
- **One pluggable step.** A run owns exactly one thing it does not implement: `decide`. The core keeps the event, the trace, the budget, the levers and the settle loop, and it imports no layer, which is what lets the runtime be released on its own.
- **A sandbox that is a capability boundary.** `runWorker` runs one pack in its own process, gated by the registry before that process exists and initialized with a role it may not declare for itself. The child gets events and nothing else: no state, no budget, no trace, no rendering, no credential.
- **No first-party privilege.** A pack written anywhere is a manifest and a pipe; the same gate checks it and the same registry grants it. Location confers nothing, and being shipped here is not a grant.
- **A classifier that is an engine, not a GitHub function.** What a write *is* is four classes - read, serial, coalescible, squashable - and everything the gate does follows from the answer. A service is a provider file, not a branch: `classifiers/github-rest.mjs`, `classifiers/stripe.mjs`, `classifiers/openai.mjs` and `classifiers/registry.mjs` ship, and the last two are not forges at all - one is an agent API, the other publishes to npm, PyPI, crates.io and a container registry, where a version is immutable and a digest is a fact. An unrecognised write is always serial, and that default is not configurable. A rule may also declare `when`, so one route can carry two classes: a chat completion that names its conversation is a coalescible turn with a cancellation, and one that does not is a serial charge.
- **A budget with an owner.** Classification says what a write is; the subject says whose limit it spends. A provider declares the kind (token, channel, account, address, session) and the caller supplies the value, so the engine knows what a service counts and never derives a secret. A full row defers for exactly one window - it never drops the work - and the table refuses at its cap rather than evicting a row.
- **A call costs its weight.** A forge charges a call; an agent API charges inputs. A rule may declare `weight`, a merge sums only the weights a provider declared, and `sendPlan` spends the call's weight from the subject's row. Forty embedding chunks cost forty units however they arrive; three merged labels cost one call.
- **A loser can be cancelled.** A coalescible rule may declare `abort`, and then a superseded write is a cancellation the caller must perform - because a streamed generation that lost is still arriving and still billed. The plan names it either way, so nothing disappears silently.
- **A boilerplate agent definition.** `agents/pipestruct-gatekeeper.md` is Markdown with the YAML front matter coreforge's agents already use, plus a `gate` block binding the agent to a provider, a subject, the nine stages and a budget window. The schema is closed, the tool vocabulary is data, `schemas/agent.json` serves hosts outside the loop, and `pipestruct agent <file.md>` / `pipestruct agents <dir>` validate. Every field is enforced: `budgetsFor`, `assertStageAllowed`, `assertProvider`.
- **The five extension layers**, being `packs/`, `adapters/`, `connectors/`, `srv/` and `services/`. The layer a module lives in decides what it may do, and `pipestruct layers` refuses an extension that imports authority its layer does not grant. The source is read, never imported, so a hostile contribution cannot run during the check.
- **The `services/` layer**, for anything that has to stay alive between forwards. The four levers are pure, so a refilling bucket or a half-open breaker needs somewhere to live, and a service that cannot stop is refused rather than leaked.

The six packs are `pipe-conditional-cache` (authenticated conditional reads), `pipe-write-coalesce` (last write wins per key, force push exempt), `pipe-tree-squash` (many writes of one tree become one commit), `pipe-mutative-pace` (serial operations, spaced, Retry-After obeyed), `pipe-header-policy` (the browser boundary: baseline headers, a CSP for HTML, and a refusal for a CORS pair that cannot hold) and `pipe-secret-scan` (a payload carrying a credential shape is refused by name, never echoed).

```bash
node bin/cli.mjs lint packs
node bin/cli.mjs packs packs
node bin/cli.mjs audit --trace labs/trace.json
node bin/cli.mjs layers .
```

Zero runtime dependencies. Node 20 or newer.

The package exposes one engine through a closed set of specifiers:

| Specifier | What it is |
| --- | --- |
| `pipestruct` | the engine |
| `pipestruct/harness`, `pipestruct/contract`, `pipestruct/levers`, `pipestruct/refusals`, `pipestruct/stages`, `pipestruct/agent`, `pipestruct/budget`, `pipestruct/classify` | the named modules |
| `pipestruct/src/<name>` | any other engine module, by its file name without the extension |
| `pipestruct/classifiers/<name>` | a service provider |
| `pipestruct/connectors/github-rest/gate` | the plan, send and read doors |
| `pipestruct/adapters/<name>` | an adapter manifest, as JSON |
| `pipestruct/schemas/<name>` | a JSON schema, as JSON |

A JSON surface needs the ordinary import attribute: `import schema from 'pipestruct/schemas/record' with { type: 'json' }`. The extension is not part of the specifier, for the same reason `pipestruct/src/harness` does not end in `.mjs`. `pipestruct/src/worker-child` is blocked on purpose, because importing it reads stdin and never returns.

## One worked example

`examples/dotthis-consumer/` binds this host to a markdown-record format. It reads a tree, maps its four states onto the four tiers, classifies each kind as a value (mergeable) or an event (serial), and refuses a blessed record that points into `staging`. It is one example of a consumer and not the shape a consumer has to take; the format is a detail of the example, not of the engine.

```bash
node examples/dotthis-consumer/run.mjs /path/to/project
```

## Status

0.9.0 is on npm, published 2026-12-21. It is a runnable engine, not a general-purpose HTTP client: nothing in this repository dials a network on its own, and the `http` and `forge` renderings are shapes that need an injected transport rather than a shipped client. What is real: the contract, the levers, the trace and its audit, the registry, the tenants, the response cache, the in-flight cap, the linter, the layer gate, the nine stages, the worker wire and the records. The five properties are enforced by `test/properties.test.mjs` and pass.

The release ladder is in `DEPLOY.md`; the 0.9.x cuts are manual `npm publish` releases, and 1.0.0 uses the trusted publisher now configured for this repository. The normative contract is `docs/reference/pipe-contract.md`. The design record is `labs/prd-pipestruct.md`, and the landing queue is `labs/TASKS.md`.

## Related

- [packstruct](https://github.com/dhaupin/packstruct): the manifest spec this engine implements and cites rather than imports
- [crashtest](https://github.com/dhaupin/crashtest): the adversarial harness this layer extends for simulation and audit
