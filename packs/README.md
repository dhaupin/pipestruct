# packs/ - the extension-surface directory

This directory holds packs: self-contained policy bundles that teach the frame what to do with an event. It is not empty. Seven packs ship in `packs/public`, and they are the examples the docs run.

## The shape

```text
packs/public/<pack-name>/     tracked, shipped packs
packs/local/<pack-name>/      gitignored, private packs (same semantics, different visibility)
  pack.json                   required manifest (schemaVersion 1)
  <entry>                     required - the file pack.json's "entry" names
  README.md                   the rule, stated before the module is described
```

`pack.json` at SPEC v1: `schemaVersion` (must be 1), `name` (kebab case, must match its directory), `description`, `version` (the pack's own semver, never bumped for an engine release), `entry` (a relative path that must exist), optional `armedByKey`, plus the host-owned keys the spec acknowledges. Extra files are allowed.

The entry is an ES module, except in a worker pack, where it is the host-native program the child runs. Name a module `index.mjs` unless the nearest `package.json` sets `"type": "module"`; Node reads a `.js` file as CommonJS otherwise, and the loader refuses that case with `bad_manifest` and names the fix.

## The seven that ship

| pack | class it handles | what it decides |
| --- | --- | --- |
| `pipe-write-coalesce` | coalescible | last write wins per key at the flush; a force push is exempt and forwards alone |
| `pipe-tree-squash` | squashable | many writes of one tree become one commit; a serial operation is refused |
| `pipe-mutative-pace` | serial | one operation at a time, spaced, `Retry-After` obeyed with a one hour ceiling |
| `pipe-conditional-cache` | read | remembers an etag per key and sends `If-None-Match`; a `304` reuses the body and does not spend |
| `pipe-header-policy` | read with headers | baseline security headers, a CSP for HTML, a refusal for a CORS pair that cannot hold |
| `pipe-secret-scan` | any | refuses a payload carrying a credential shape, naming the pattern and the path and never the value |
| `pipe-python-rules` | coalescible and serial | a Python child applies a table: coalescible work merges on its key, serial work is paced, and an unmatched event takes the declared fallback |

Every pack has a `README.md` beside its manifest with its full rule.

## Add one

Copy a shipped pack, rename the directory and the manifest, and write the rule in the README first. Then check it and run it:

```bash
PACKS="$(npm root)/pipestruct/packs/public"
npx pipestruct lint ./packs
npx pipestruct run --pack "$PACKS/pipe-write-coalesce" --events ./events.json
```

A pack imports only `pipestruct/contract` and `pipestruct/refusals`; the surface gate refuses anything else before the module is imported. A pack from outside this repository runs out of process behind `worker: 1` by default, where the boundary is a process rather than a scan. [Writing a pack](../docs/reference/writing-a-pack.md) is the long form, and [Recipes](../docs/recipes.md) is the same frame applied to eight tasks.

## Who owns what (the struct family)

- **The spec** lives in [dhaupin/packstruct](https://github.com/dhaupin/packstruct): the frozen manifest table, the entry profiles, the lifecycle norms and the `implements: packstruct@1` pin convention.
- **packstruct** is also the linter: `packstruct lint <packs-dir>` enforces the manifest grammar and the directory contract. Adopting repos pin the SPEC and wire the lane in CI.
- **crashtest** is the `scenario`-profile reference implementation, and its packs double as the corpus packstruct lints against.
- **poststruct** is the `check`-profile sibling, for pure-reading verifiers over files on disk.
- **eyestruct** is the `check`-profile capture lane for visual memory.
- **govstruct** holds the family roster; **coreforge** rigs the site half, **monoforge** stamps the repo half, and **railyard** composes them.

This repository implements the `pipe` profile. A change to `src/packs.mjs` or the `decide` contract is a change to a published profile, so check the packstruct row before moving a rule.

## Rules for this directory

- One manifest grammar. The manifest shape validates once; a host that adds meaning to a key owns that extension.
- Pack semver is per pack. An engine release does not bump a pack.
- A pack is a policy, not a privilege. A pack cannot dial, hold a clock or keep state between runs; those are other layers.
