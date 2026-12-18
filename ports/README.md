# Ports

A port is a second implementation of the pipe contract in another language. It is not a layer: `packs`, `adapters`, `connectors`, `srv` and `services` are privilege tiers *inside* one engine, and a port has its own of each. One axis, one set of words.

A port is proven by `spec/conformance/cases/`, not by reading this engine. That is why a case can name its pack as **data** (`packFromTable` / `pack_from_table`): a case that names a JavaScript module can only be run by a JavaScript engine, which would make the suite a test of this implementation rather than of the contract.

## The reading order

The engine is written so that each module has one job, and the port follows the same order, because each file depends on the ones above it.

| engine | what it holds | port file (`python`) |
|---|---|---|
| `src/refusals.mjs` | the vocabulary, read from `spec/refusals.json` at runtime | `pipestruct/refusals.py` |
| `src/contract.mjs` | verdicts, actions, the receipt | `pipestruct/contract.py` |
| `src/levers.mjs` | budget, coalesce, squash, defer | `pipestruct/levers.py` |
| `src/table.mjs` | a pack as data, which is what makes cases portable | `pipestruct/table.py` |
| `src/renderings.mjs` | virtual, file, srv; http and forge refuse without a transport | `pipestruct/renderings.py` |
| `src/trace.mjs` | `trace: 1`, plan before effect | `pipestruct/trace.py` |
| `src/harness.mjs` | the settle order | `pipestruct/harness.py` |
| `src/ledger.mjs` | the durable budget, in the same file format | `pipestruct/ledger.py` |

Nothing in that table is a layer. It is a reading order.

## What a port must get right

`spec/SPEC.md` section 9 is the normative list. In practice, four of the five are receipts a case can check, and the fifth is a file:

1. **Load a pack that conforms to packstruct v1**, and refuse a manifest that does not, with the code the file names.
2. **Produce a decision in the vocabulary**, and refuse `unknown_verdict` or `unknown_action` for anything outside it.
3. **Settle in the order section 4 states**, including the merge flush after the event list and the budget defer with the frame's own reason.
4. **Write the receipt with its ten fields** (`pipe`, `event`, `key`, `class`, `attribution`, `verdict`, `action`, `reason`, `outcome`, `at`), and a trace with the `trace: 1` marker.
5. **Refuse with a code `spec/refusals.json` carries**, never an invented one.

## What a port may skip, and must say so

A port that cannot load JavaScript packs reports those cases as **skipped**, never as passing. A silent skip is the vacuous green this repository refuses; the Python port prints its skip list on every run, and `test/port.test.mjs` asserts that the list is exactly the module-pack cases.

## Adding a language

Copy the reading order, implement the five obligations, and run:

```console
$ python3 -m pipestruct conformance ../../spec/conformance/cases
```

Then hold the new port to receipt parity the way `test/port.test.mjs` holds the Python one: run the same events through both engines and compare the receipts field for field, `attribution` and `at` included. A port that agrees on verdicts and disagrees on the clock is not a port yet.
