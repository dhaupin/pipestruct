# The pack surface, `surface: 1`

A pack decides. It does not act, dial, read the host, or carry its own dependencies. This document is the rule that keeps that true after the first pack is published by somebody else.

The reason is not tidiness. Every gate in this frame lives on the far side of an import: the tier check, the arming key, the budget, the trace, the receipt. A pack that imports the rendering layer has a socket, and a pack with a socket has a way around all five. The surface is the attack surface, so the surface is a gate.

## What a pack may import

Two modules, by relative path or by package subpath:

| specifier | what it carries |
|---|---|
| `pipestruct/contract` | the verdict and action vocabulary, `decision`, `receipt` |
| `pipestruct/refusals` | the refusal vocabulary, `refuse` |

A pack in this repository may also reach them by path (`../../../src/contract.mjs`), because a pack that ships with the frame is not installed from a registry. The path is resolved and compared to the engine's own two files (`src/surface.mjs`, the `VOCABULARY` set), so "by path" means those files and not any file with the name: the rule used to match the basename, and a pack shipped beside another pack could import its neighbour's `contract.mjs` - a module that decides - with the scan reporting a clean tree.

Nothing else. Specifically refused:

- `node:*` builtins, all of them, including `node:fs` and `node:crypto`. A pack that needs a hash asks the frame for a rendering or a service that hashes, because that is where the audit record lives.
- any dependency the frame did not audit. A pack with a `node_modules` is a pack whose behaviour cannot be read from its own source.
- any module in `src/` other than the two above, including the package root. `pipestruct` exports the frame: `createRenderings`, `runWorker`, `createFabric`, `createTrace`. Importing it is the one import that makes every gate optional, so it is refused with the two subpaths named.
- a computed `import(name)`. It cannot be read, so it is not run. The same applies to a template literal used as a specifier.

## What a pack may touch

The host's globals are the host's:

| global | why it is refused |
|---|---|
| `process` | the process is not the pack's to exit, inspect or read |
| `globalThis` | a pack may not reach the global object |
| `eval`, `new Function` | code built at runtime cannot be audited |
| `fetch`, `XMLHttpRequest`, `WebSocket` | a dial goes through a rendering, never around one |
| `createRequire` | a pack may not build a require of its own |

`fetch` is the one that matters most. A pack that calls it has dialled with no tier, no arming key, no budget and no receipt, which is every control at once.

## Reading, and what reading cannot see

The scan is static. It reads the file, follows relative imports inside the pack directory, and stops at the two allowed modules. It does not execute anything, which is why it can refuse a pack before the import that would run it.

A local helper is followed, so an import one file away is still found. Comments and string bodies are masked before the scan, so a pack that mentions `fetch` in a sentence is not a pack that calls it.

A regular expression is masked as one token and a template's `${}` is read as code again inside the literal. Neither was true before: `/['"]/` opened a string that never closed and blanked the rest of the file, so one line at the top of a pack hid every `fetch(` after it, and a call inside `${}` was inside the literal as far as the mask was concerned. A `/` is a regex only where a value may start, so the character before it decides - after an identifier, a `)` or a `]` it is a division.

A static scan reads what a file says and not what it computes. Three things it therefore does not catch:

- a property reached through a value it cannot resolve, such as `(0, eval)('...')` or a global found by walking `Object.getPrototypeOf`,
- a name assembled from pieces and then used as a specifier, which is refused as a computed import rather than resolved,
- anything a native addon or a prototype mutation does after the module is loaded.

For those, the answer is not a better regex. It is the worker boundary: a pack you do not trust runs out of process behind `worker: 1`, where it holds no state, no budget, no trace and no rendering, because none of them are in its process. `spec/worker.md` is that wire.

So the rule has two halves, and the second is the one that holds. **The scan is a review gate:** it refuses the honest mistake and the lazy privilege grab, and it is not a boundary, because a static scan can never be complete. **The worker wire is the boundary:** a pack from outside this repository runs out of process by default, and the scan still runs, because a refusal before the process exists is cheaper than one after it. A repository pack runs in process with the scan, because the repository is the review.

## Where it is enforced

| place | what it does |
|---|---|
| `loadPack` | refuses before the import, so the module never runs |
| `runWorker` | refuses in the parent, before the child is spawned |
| `lintPacks` | reports every finding as `pipestruct_layer_capability` and does not hold the pack |

The refusal code is `layer_capability`, which is registered as "an extension imports authority its layer does not grant". One code for imports, globals and computed specifiers, because they are one failure: the pack reached for something the frame did not hand it.

## A pack that needs more

The answer is never a wider surface. It is one of:

- a **rendering** the frame already offers, declared in the pipe, so the dial is tiered, armed and recorded,
- a **service** the operator runs, so the capability is named and tiered rather than implied,
- a **hook** at one of the four frame points, so the pack observes a decision instead of reaching around it.

If none of those covers it, the capability is missing from the frame, and that is a change to the frame with a spec and a receipt, not a permission granted to one pack in a comment.
