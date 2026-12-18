# Dialects: what a port is, and what it is not

The question: should `ports/` borrow vant's and mycelium's adapters / connectors / srv shape, so a third language is cheaper to add?

The short answer is no, and the reason is a category error worth writing down, because it is easy to make twice.

## Two axes that look like one

| axis | question it answers | who owns it |
|---|---|---|
| **layer** | what privilege may this module hold, inside one engine? | the registry (`packs`, `adapters`, `connectors`, `srv`, `services`) |
| **dialect** | what language is this engine written in? | nobody. A port is a peer of the engine, not a tier inside it |

mycelium's `mycelium_ext/{adapters,connectors,srv}` is the first axis. Reading its own docstrings:

- **adapter**: "semantics for one family and name... It does not own a socket, credentials, a database path, or session state; those belong to a connector."
- **connector**: "principal, binding, session, and protocol." It owns the socket.
- **srv**: "typed sidecar function contract shared by Python, Julia, and other runtimes."

vant draws the same three lines in `lib/adapters/`, `lib/connectors/`, and `lib/connectors/SRV-CONTRACT.md` (a token-checked `/health`, `/eval`, `/stop` wire with a `contract` version marker, spoken by a Rust and a Julia sidecar).

pipestruct already has all three, under its own names:

| their tier | pipestruct equivalent | where |
|---|---|---|
| adapter | **pack**: decides on one pipe, holds no socket | `src/packs.mjs`, `packs/public/*` |
| connector | **rendering + injected transport**: owns the dial, needs an armed key, refused on `staging` | `src/renderings.mjs`, `src/tiers.mjs` |
| srv | **worker**: out of process, registry-gated before the process exists, events only, contract enforced at the boundary | `src/worker.mjs` |

So `ports/python/` is not a fourth tier and must not become one. A port is a second implementation of the *whole* engine: it has its own packs, its own renderings, its own worker or none. Filing a port under "connectors" would say a port is something you dial, and would invite the registry to grant it, which is meaningless: the registry grants *inside* an engine, and a port does not sit inside another one.

## What is worth borrowing, translated

### 1. A dialect manifest, so coverage is a claim under test

mycelium validates an adapter on registration: `id` matches `family.name`, `version` is an integer ≥ 1, `capabilities` maps strings to booleans, and an invalid manifest cannot be registered. The discipline is the point: **what an extension claims is data, and the gate checks the data**.

Today the Python port's coverage is prose in `ports/python/README.md` plus a skip list in the conformance report. That is honest but unfalsifiable: nothing fails if the prose drifts.

A `dialect.json` per port turns it into a check:

```json
{ "dialect": 1, "id": "py.reference", "language": "python", "prefix": "pipestruct_",
  "implements": ["contract", "levers", "table", "renderings", "trace", "harness", "ledger"],
  "skips": [
    { "case": "coalesce-three-writes", "why": "names a JavaScript pack" },
    { "case": "mash-takes-the-strictest", "why": "mash is not ported" }
  ] }
```

The suite then checks three things and fails on any of them: every case the manifest does not skip **passes**; every case the manifest skips **is** skipped; every skip names a case that exists. A port can still skip what it likes, but it has to say so in a file that is checked, which is the difference between a limitation and an excuse.

### 2. A module map, so a third language starts with an order rather than a guess

The reason the Python port took an afternoon is that `src/*.mjs` has a counterpart per module, and the dependency order is the file order:

| engine | port | what it holds |
|---|---|---|
| `src/refusals.mjs` | `pipestruct/refusals.py` | the vocabulary, read from `spec/refusals.json` at runtime |
| `src/contract.mjs` | `pipestruct/contract.py` | verdicts, actions, the receipt |
| `src/levers.mjs` | `pipestruct/levers.py` | budget, coalesce, squash, defer |
| `src/table.mjs` | `pipestruct/table.py` | a pack as data, which is what makes cases portable |
| `src/renderings.mjs` | `pipestruct/renderings.py` | virtual, file, srv; http and forge refuse without a transport |
| `src/trace.mjs` | `pipestruct/trace.py` | `trace: 1`, plan before effect |
| `src/harness.mjs` | `pipestruct/harness.py` | the settle order |
| `src/ledger.mjs` | `pipestruct/ledger.py` | the same file format, so one quota spans two languages |

Nothing in that table is a layer. It is a reading order.

### 3. The srv idea belongs to packs, not ports

There are two different requests hiding behind "extend to other languages", and they are not the same product:

| request | what it means | what it costs | what it risks |
|---|---|---|---|
| **a port** | another implementation of the engine | a conformance suite and a reading order | divergence, caught by parity tests |
| **a foreign pack** | a pack written in Python, run *inside* this engine | a typed wire contract and the worker leg | a boundary that leaks, which is the whole security story |

The second one is vant's SRV-CONTRACT problem, and pipestruct already has the shape of the answer in `src/worker.mjs`: registry-gated before the process exists, role and rules declared by the parent and checked by the child, events only, contract enforced at the boundary, timeout and kill. What it does not have is a **typed wire contract** for a decider written in another language, so today a worker is a JavaScript worker.

If that is what "other languages" means, the work is a `worker: 1` wire (request: one event plus the pipe's declared rules; response: one decision; error: one refusal code) and a Python `decide` server that speaks it. That is a small, testable piece, and it buys something a port cannot: a pack author keeps their language while the frame keeps its guarantees.

## Recommendation

1. **Do not** give `ports/` the adapter/connector/srv vocabulary. The layers are privilege; a port is a peer. One axis, one set of words.
2. **Do** add `dialect.json` plus the three checks above. Small, and it converts the port's honesty into something CI can fail on.
3. **Do** write the module map into `ports/README.md` and cite it from SPEC section 9.
4. **Then** decide whether "other languages" means ports or foreign packs. If it means foreign packs, build the `worker: 1` wire and a Python decider; the port is already enough to prove the contract.

## What was decided

Both were adopted, and the third language is planned for rather than waited for:

- **A dialect manifest per port**, `dialect: 1`, checked by `test/dialect.test.mjs`. A skip is a rule plus a reason, the predicted set is computed from the rule, and the port's own report has to agree. A claimed module must exist as a file. The id must start with the language so ports group without a lookup table.
- **A checked vocabulary.** `conformance` now reports a `vocabulary` block, and the probe proves an unregistered code comes back as `unregistered_code` instead of travelling as an invention. A port that hardcoded a subset reports a shorter count and the test compares it with the file.
- **The layer vocabulary stays with the layers.** `packs`, `adapters`, `connectors`, `srv` and `services` remain privilege tiers. `ports/` gets no such words.

The order is: a third port next (PHP is the likely one, and the manifest is what makes it a checklist instead of an archaeology exercise), then foreign packs behind a `worker: 1` wire if the need arrives first.

## The open question

A dialect manifest describes coverage of the *cases*. It does not describe the engine's **vocabulary**: a port could pass every case and still invent a refusal code the file does not carry, because the cases do not enumerate all 69. The cheapest closure is a case that asserts the port's code list equals `spec/refusals.json`, which the Python port can already do by reading the file. That is the next case to write, whichever way the ports question lands.
