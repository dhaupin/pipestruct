# pipestruct 1.0.0

> **Dangerous things, done safely.**
> A broker for privileged operations: your extension asks, the frame holds the credential and the socket, and every answer is a receipt you can read later.
>
> [npm](https://www.npmjs.com/package/pipestruct) · [docs](https://docs.creadev.org/pipestruct) · [landing](https://pipestruct.creadev.org) · MIT

pipestruct is the layer between an agent or an extension and the dangerous part of a call. It decides what the call is, whether it may happen, whose budget it spends, and what the record says afterward. The extension never holds the credential, the socket, or the retry loop.

The pattern is the one a phone uses to hand an app a privileged call without handing it root. The app asks, the broker holds the privilege, checks the grant, does the dangerous part, and tells the app what happened.

## 60-second first run

```bash
mkdir pipe-demo && cd pipe-demo
npm init -y
npm install pipestruct

cat > events.json <<'JSON'
[{"id":"e1","key":"src/a.js","class":"coalescible","seq":0,"payload":{"body":"v1"}},
 {"id":"e2","key":"src/a.js","class":"coalescible","seq":1,"payload":{"body":"v2"}}]
JSON

PACKS="$(npm root)/pipestruct/packs/public"
npx pipestruct run --pack "$PACKS/pipe-write-coalesce" --events ./events.json
```

The run prints one JSON object: `receipts` is the list of decisions and `trace` is the record of the run. Two writes to one key become one call.

| event | action | verdict | reason | outcome |
| --- | --- | --- | --- | --- |
| e1 | merge | SHAPED | queued for last write wins on the key | nothing sent |
| e2 | merge | SHAPED | queued for last write wins on the key | nothing sent |
| e2 | forward | SHAPED | coalesced 2 writes of src/a.js | virtual |

`outcome: virtual` means the call was recorded, not dialed. Nothing in this package opens a socket on its own.

[Start here](https://docs.creadev.org/pipestruct/start) takes that output apart and ends with a pack you wrote. [Recipes](https://docs.creadev.org/pipestruct/recipes) applies the same frame to eight tasks: pace a serial API, refuse a secret, make a read conditional, add a header policy, defer instead of drop, receipt one action over many calls, validate an agent definition, and prove that nothing dials.

## Write your first pack

A pack is a directory with a `pack.json` and an entry module. Most extensions are a pack; you do not need to write an adapter, a connector, a server or a service.

```json
{
  "schemaVersion": 1,
  "name": "pipe-hello",
  "description": "Forwards a read and says why.",
  "version": "0.1.0",
  "entry": "index.mjs"
}
```

```js
import { ACTION, VERDICT, decision } from 'pipestruct/contract';

export default {
  id: 'pipe-hello',
  appliesTo: (event) => event.class === 'read',
  decide() {
    return decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'a read, nothing to coalesce' });
  },
};
```

The entry is an ES module. Name it `.mjs` unless the nearest `package.json` sets `"type": "module"`; the loader refuses the CommonJS case with a named refusal instead of a stack. A pack imports only `pipestruct/contract` and `pipestruct/refusals`, and the surface gate refuses anything else before the module is imported. [Writing a pack](https://docs.creadev.org/pipestruct/reference/writing-a-pack) has the full shape.

## What it is for

The extensions it is built for are security and QoS: a header policy a consumer cannot forget, a credential refused before it reaches the network, a response refused because its CORS pair cannot work, a burst held because the forge will ban it, an agent's forty tool calls receipted as one action.

A request goes from A to B through a declared channel, and the channel carries the policy. The engine owns the decisions, the levers, the trace and the records; the pack owns the policy.

## What is inside

- **The four levers**: budget, coalesce, squash and pace. They are pure functions over a fixed list of events, so a property can be tested without a clock and without a socket.
- **The five renderings**: `virtual`, `file`, `srv`, `http` and `forge`. The first three never dial. The last two refuse while unarmed, and refuse again when armed without an injected transport.
- **The write-ahead trace** and its three postures. `audit` reads a recorded trace offline and checks the five properties. `replay` re-runs the recorded decisions against the virtual rendering, so a run is reproducible without spending a call.
- **A fan-out receipt**: one named action over many tool calls. The body names every attempt by the hash of its trace, and `meta.action` is the most severe any attempt reached.
- **Provisioned instances** with their own budget, queue, state, key and trace. Isolation is checked rather than assumed, and revocation destroys the key and the state in one step.
- **The four tiers**: `local`, `private`, `staging` and `public`. A tier never widens without a grant, and `staging` publishes its receipts while being unable to dial.
- **A closed refusal registry.** Every refusal is a registered code, and an unregistered code is itself a refusal, so a typo cannot become a logged finding.
- **Nine stages**: before, during and after around CI, a publish and a request. A `before` may refuse, a `during` may act, an `after` may only observe.
- **A global registry** of objects, groups, permissions, travelers and schemas. A traveler holds a permission and an object together, its layer caps what it may ever hold, and `admin` belongs to no layer.
- **Four hook points** and **mashing**: several packs over one event stream with the strictest decision winning, so adding a pack can tighten a policy and never relax it.
- **A sandbox that is a capability boundary.** `runWorker` runs one pack in its own process, gated by the registry before that process exists. The child gets events and nothing else.
- **A pack surface gate.** A pack may import `contract` and `refusals` and nothing else, and a pack from outside this repository runs out of process behind `worker: 1` by default.
- **A classifier that is an engine, not a GitHub function.** What a write is comes down to four classes: read, serial, coalescible, squashable. A service is a provider file, not a branch, and an unrecognised write is always serial.
- **A budget with an owner.** A provider declares the subject kind (token, account, channel, address, session) and the caller supplies the value. A full row defers for one window and never drops the work.
- **A durable count.** `--ledger <file>` makes a quota survive the process, with a lock so two runs share one count. A ledger that cannot be read refuses rather than starting at zero.
- **Tenants, a response cache and an in-flight cap.** One credential per tenant, a cached etag revalidates and a `304` does not spend, and a full concurrency row defers instead of dropping.
- **Two peer ports.** Python and PHP are held to the same conformance cases and the same receipts, and the worker wire lets a pack decide in another language.
- **No first-party privilege and no runtime dependencies.** A pack written at home and a pack shipped here are the same to the frame. Node 20 or newer.

## The package surfaces

One engine through a closed set of specifiers:

| Specifier | What it is |
| --- | --- |
| `pipestruct` | the engine |
| `pipestruct/harness`, `pipestruct/contract`, `pipestruct/levers`, `pipestruct/refusals`, `pipestruct/stages`, `pipestruct/agent`, `pipestruct/budget`, `pipestruct/classify` | the named modules |
| `pipestruct/src/<name>` | any other engine module, by its file name without the extension |
| `pipestruct/classifiers/<name>` | a service provider |
| `pipestruct/connectors/github-rest/gate` | the plan, send and read doors |
| `pipestruct/adapters/<name>` | an adapter manifest, as JSON |
| `pipestruct/schemas/<name>` | a JSON schema, as JSON |

A JSON surface needs the ordinary import attribute: `import schema from 'pipestruct/schemas/record' with { type: 'json' }`. `pipestruct/src/worker-child` is blocked on purpose, because importing it reads stdin and never returns.

## Docs map

- **Start here** <https://docs.creadev.org/pipestruct/start> - install, first run, first pack.
- **Recipes** <https://docs.creadev.org/pipestruct/recipes> - eight tasks with real output.
- **FAQ** <https://docs.creadev.org/pipestruct/faq> - the short answers a new user asks.
- **The pipe contract** <https://docs.creadev.org/pipestruct/reference/pipe-contract> - the normative shape.
- **The stable surface** <https://docs.creadev.org/pipestruct/reference/stable-surface> - what 1.x will not change.
- **Release posts** <https://docs.creadev.org/pipestruct/discussions/> - one per released version.
- **Release runbook** [DEPLOY.md](https://github.com/dhaupin/pipestruct/blob/main/DEPLOY.md) - the publish ladder and the phone lane.
- **Contributor conventions** [AGENTS.md](https://github.com/dhaupin/pipestruct/blob/main/AGENTS.md) and [CONTRIBUTING.md](https://github.com/dhaupin/pipestruct/blob/main/CONTRIBUTING.md) - the gates, the PR flow and the changelog fragment rule.
- **Security policy** [SECURITY.md](https://github.com/dhaupin/pipestruct/blob/main/SECURITY.md) - the scope and the private channel.
- **The design record** [labs/prd-pipestruct.md](https://github.com/dhaupin/pipestruct/blob/main/labs/prd-pipestruct.md) and the history [labs/TASKS.md](https://github.com/dhaupin/pipestruct/blob/main/labs/TASKS.md).
- **The spec** [spec/SPEC.md](https://github.com/dhaupin/pipestruct/blob/main/spec/SPEC.md) - the normative text a port implements.

## Status

The tree is **1.0.0** and `CHANGELOG.md` is dated 2026-12-21. The registry's `latest` is **1.0.0**, published from the `v1.0.0` tag through the OIDC trusted publisher, with the same tarball attached to the GitHub release. `npm install pipestruct` installs 1.0.0; 0.9.0 remains available and shares the same contract and the same packs.

It is a runnable engine, not a general-purpose HTTP client. Nothing in this repository dials a network on its own, and the `http` and `forge` renderings are shapes that need an injected transport rather than a shipped client. What is real: the contract, the levers, the trace and its audit, the registry, the tenants, the response cache, the in-flight cap, the linter, the layer gate, the nine stages, the worker wire and the records. The five properties are enforced by `test/properties.test.mjs` and pass.

## Related

- [packstruct](https://github.com/dhaupin/packstruct): the manifest spec this engine implements and cites rather than imports
- [crashtest](https://github.com/dhaupin/crashtest): the adversarial harness this layer extends for simulation and audit
- [coreforge](https://github.com/dhaupin/coreforge): the site and docs rig this repository ships from

## License

MIT. See [LICENSE](https://github.com/dhaupin/pipestruct/blob/main/LICENSE).
