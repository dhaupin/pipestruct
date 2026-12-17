# Changelog

All notable changes to pipestruct will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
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

## [0.1.0] - 2026-12-17

### Notes
- 0.9.x is the manual npm release ladder; publish.yml refuses 0.x.
- 1.0.0 flips OIDC trusted publishing.
