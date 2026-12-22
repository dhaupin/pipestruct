# Ports

A port is a second implementation of the pipe contract in another language. It is not a layer: `packs`, `adapters`, `connectors`, `srv` and `services` are privilege tiers *inside* one engine, and a port has its own of each. One axis, one set of words.

A port is proven by `spec/conformance/cases/`, not by reading this engine. That is why a case can name its pack as **data** (`packFromTable` / `pack_from_table`): a case that names a JavaScript module can only be run by a JavaScript engine, which would make the suite a test of this implementation rather than of the contract.

## The reading order

The engine is written so that each module has one job, and the port follows the same order, because each file depends on the ones above it.

| engine | what it holds | python | php |
|---|---|---|---|
| `src/refusals.mjs` | the vocabulary, read from `spec/refusals.json` at runtime | `pipestruct/refusals.py` | `src/refusals.php` |
| `src/contract.mjs` | verdicts, actions, the receipt | `pipestruct/contract.py` | `src/contract.php` |
| `src/levers.mjs` | budget, coalesce, squash, defer | `pipestruct/levers.py` | `src/levers.php` |
| `src/table.mjs` | a pack as data, which is what makes cases portable | `pipestruct/table.py` | `src/table.php` |
| `src/renderings.mjs` | virtual, file, srv; http and forge refuse without a transport | `pipestruct/renderings.py` | `src/renderings.php` |

The rendering table is a keyed door in every engine: a name that is not a non-empty string is `unknown_rendering` before the lookup, so a list in Python or an array in PHP is a refusal rather than a `TypeError`.
| `src/trace.mjs` | `trace: 1`, plan before effect | `pipestruct/trace.py` | `src/trace.php` |
| `src/harness.mjs` | the settle order | `pipestruct/harness.py` | `src/harness.php` |
| `src/ledger.mjs` | the durable budget, in the same file format | `pipestruct/ledger.py` | `src/ledger.php` (schema 2, keyed by subject) |

Nothing in that table is a layer. It is a reading order.

## The two ports

| id | language | how it runs | what it is for |
|---|---|---|---|
| `python.reference` | Python 3 | `python3 -m pipestruct conformance` | the reference port: the whole contract, a CLI, and a worker child (`pipestruct/worker.py`) |
| `php.reference` | PHP 8 | `php bin/conformance.php` | the embedding port: `require_once()` and no autoloader, so a WordPress plugin on shared hosting can use it |

The PHP port targets PHP 8 with no extensions beyond `json`, no autoloader, and no long-lived process, because the case it exists for is a request-scoped throttle inside somebody else's shared hosting. It does not port the mash, the hooks, the worker boundary or the fabric yet, and its `dialect.json` says so.

Its ledger is schema 2: the engine's is a single counter, this one is keyed by subject and claim, so each refuses the other's file rather than reinterpreting it. `ports/php/examples/throttle.php` is the working model of the request lifecycle built on it: `before` decides, `during` acts, `after` observes. `labs/throttle.md` is why it has that shape.

## The host the port was built for

`ports/php/wordpress/` is the wiring: an mu-plugin that gates reads on `parse_request` using `ports/php/examples/throttle.php` and the port's ledger. It sits inside the port rather than beside it because it is not a second implementation of the contract - it is one host's use of this one, and the port's own `dialect.json` is the claim about what the port covers.

## What a port must get right

`spec/SPEC.md` section 9 is the normative list. In practice, four of the five are receipts a case can check, and the fifth is a file:

1. **Load a pack that conforms to packstruct v1**, and refuse a manifest that does not, with the code the file names.
2. **Produce a decision in the vocabulary**, and refuse `unknown_verdict` or `unknown_action` for anything outside it.
3. **Settle in the order section 4 states**, including the merge flush after the event list and the budget defer with the frame's own reason.
4. **Write the receipt with its ten fields** (`pipe`, `event`, `key`, `class`, `attribution`, `verdict`, `action`, `reason`, `outcome`, `at`), and a trace with the `trace: 1` marker.
5. **Refuse with a code `spec/refusals.json` carries**, never an invented one. A detail that is not a string is rendered by the port's own `show`, because a refusal that throws while naming what it refused is not a refusal.

## What a port may skip, and how it says so

A port that cannot load JavaScript packs reports those cases as **skipped**, never as passing. A silent skip is the vacuous green this repository refuses.

Each port ships a `dialect.json` that states the skip as a **rule** rather than a list, so the claim can be checked instead of trusted:

```json
{ "dialect": 1, "id": "python.reference", "language": "python",
  "prefix": "pipestruct_", "codes": "spec/refusals.json",
  "run": ["python3", "-m", "pipestruct", "conformance"],
  "parity": ["python3", "-m", "pipestruct", "run"],
  "implements": ["refusals", "contract", "levers", "table", "renderings", "trace", "harness", "ledger"],
  "skips": { "when": "given.pack is a string", "why": "the case names a JavaScript module..." },
  "not_ported": ["mash", "hooks", "worker", "fabric", "services"] }
```

`test/dialect.test.mjs` computes the predicted skip set from that rule and fails when the port's report disagrees with it, when a claimed module has no file in the port, when the id does not start with the language, when the prefix differs from `spec/refusals.json`, or when the port reports a vocabulary the file does not carry.

`parity` is the other command: given `--pack`, `--events` and `--budget`, it prints `{"receipts": [...]}`. The test runs the same pack through this engine and through the port and compares the receipts **field for field**, so a port that gets `at`, `attribution` or the merge flush wrong cannot pass by passing the cases alone.

The manifest is also where the vocabulary is checked. `conformance` reports a `vocabulary` block: the source, the number of codes, whether any is unregistered, and a probe proving that a code the file does not carry comes back as `unregistered_code`. A port that hardcoded a subset reports a shorter count, and the test compares it with the file, so the gap is a number rather than a silence.

## Adding a language

Copy the reading order, implement the five obligations, write the `dialect.json` above with your language in the id, and run:

```console
$ python3 -m pipestruct conformance ../../spec/conformance/cases
$ npm test
```

The first command is the port's own report. The second is the gate: it runs the manifest test, which is where a claim that drifted from the tree fails.

Then hold the new port to receipt parity the way `test/port.test.mjs` holds the Python one: run the same events through both engines and compare the receipts field for field, `attribution` and `at` included. A port that agrees on verdicts and disagrees on the clock is not a port yet.
