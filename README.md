# pipestruct 0.1.0

A portable chokepoint that holds the credential, paces the calls, and leaves a receipt for every decision it made about them. Part router, part firewall, part classifier, part proxy. The policy is fully extensible through five layers, the frame is extensible at four named hook points, and neither can rewrite the record. The five roles, the mechanism behind each and the limit of each are in [what it is](./docs/reference/what-it-is.md).

It exists because a memory-first agent pointed at a git repository will damage that account's standing in an afternoon without doing anything malicious. The origin, the coverage matrix and the honest gaps are in [labs/why.md](./labs/why.md).

## What this shipping skeleton provides

A request goes from A to B through a declared channel, and the channel carries the policy. This repository ships the harness that owns those decisions, six packs that exercise it, and two gates that refuse a policy or an extension which breaks the contract.

It is a mitigation layer and a CI frame before it is anything else. The extensions it is built for are security and QoS: a header policy a consumer cannot forget, a credential stripped before it leaves, a response refused because its CORS pair cannot work, a burst held because the forge will ban it.

- **The four levers**, being budget, coalesce, squash and pace. They are pure functions over a fixed list of events, so a property can be tested without a clock and without a socket.
- **The five renderings**: `virtual`, `file`, `srv`, `http` and `forge`. The first three never dial. The last two refuse while unarmed, and refuse again when armed without an injected transport, so nothing in this repository can reach the network by accident.
- **The write-ahead trace** and its three postures. `audit` reads a recorded trace offline and checks the five properties. `replay` re-runs the recorded decisions against the virtual rendering, so a run is reproducible without spending a call.
- **Provisioned instances** with their own budget, queue, state, key and trace. Isolation is checked rather than assumed, and revocation destroys the key and the state in one step.
- **The four tiers**: `local`, `private`, `staging` and `public`. A tier never widens without a grant, and `staging` publishes its receipts while being unable to dial.
- **A closed refusal registry.** Every refusal is a registered code, and an unregistered code is itself a refusal, so a typo cannot become a logged finding.
- **The SPEC v1 manifest gate**, which walks a tiered packs tree and exits non-zero on a broken manifest.
- **Nine stages**: before, during and after around CI, a publish and a request. A `before` may refuse, a `during` may act, an `after` may only observe. A gate that skips a required step is refused, and this repository publishes through its own `publish/before` stage.
- **A global registry** of objects, groups, permissions and travelers. Nothing runs under it without a traveler, a traveler holds a permission and an object together, its layer caps what it may ever hold, and `admin` belongs to no layer. The same four nouns cover a single gate, a full firewall, and a multi-tenant mesh.
- **Four hook points** on the frame itself, being `beforeDecide`, `afterDecide`, `afterForward` and `onRefusal`. A hook observes and may veto; it returns nothing, because a return value is how a rewrite starts. The registry is the gate: a named point, a declared capability, a bounded count, no duplicates.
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

## The first consumer

`examples/dotthis-consumer/` binds this host to `dhaupin/.this`. It reads a tree, maps the four states onto the four tiers, classifies each kind as a value (mergeable) or an event (serial), and refuses a blessed record that points into `staging`, because rule 7 of that spec forbids it.

```bash
node examples/dotthis-consumer/run.mjs /path/to/project
```

## Status

0.1.0 is a runnable harness, not a released product. It is not on npm yet, nothing pushes to a forge yet, and the `http` and `forge` renderings are shapes with an injected transport rather than a shipped client. What is real: the contract, the levers, the trace, the audit, the registry, the linter and the gate. The five properties are enforced by `test/properties.test.mjs` and pass.

The release ladder is in `DEPLOY.md`. The normative contract is `docs/reference/pipe-contract.md`. The design record is `labs/prd-pipestruct.md`, and the landing queue is `labs/TASKS.md`.

## Related

- [pipestruct](https://github.com/dhaupin/pipestruct): this repo is stamped from its template blocks
- [packstruct](https://github.com/dhaupin/packstruct): the manifest spec this host implements and cites rather than imports
- [crashtest](https://github.com/dhaupin/crashtest): the adversarial harness this layer extends for simulation and audit
