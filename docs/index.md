---
title: "pipestruct"
description: "pipestruct is an engine for extensions that need to do dangerous things safely. It is a broker of privileged operations: an extension asks the frame for the dangerous part and never holds it. One zero-dependency harness that throttles, coalesces, squashes, paces and budgets traffic, renders the same pipe as a virtual channel, an HTTP call, a forge API call, a local write or an out-of-process worker, and emits a receipt for every decision. It is a router across adapters, an outbound firewall, and a gate that turns a recorded trace into a verdict."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 1
permalink: /
layout: default
version: 0.4.0
---
# pipestruct

An engine for extensions that need to do dangerous things safely. A broker of privileged operations: an extension asks the frame for the dangerous part and never holds it, and the frame leaves a replayable trace for every decision.

```bash
npx pipestruct --help          # every verb, one line each
npx pipestruct version
npx pipestruct run --pack ./packs/pipe-write-coalesce --events ./events.json
npx pipestruct lint ./packs
```

Exit codes are part of the contract: `0` a decision was held, `1` a finding, `2` a refusal, `70` an engine error - a bug in pipestruct itself, printed with its stack and never read as a decision. A refusal names a code from `spec/refusals.json` and never invents one, and a file you name that cannot be read, parsed, or written is a refusal with the code its verb owns, not a stack trace.

The release lane is rendered from `release.publishers` in `site.config.js`, not hand-written: a `v*` tag publishes over OIDC trusted publishing with no token secret, attaches that same tarball to the GitHub release, and verifies both ladders against what is served. 0.x is allowed - `release.refuseZero` arms the refusal. See DEPLOY.md in the repo.

<div class="crosslinks">
<p><strong>More in these docs:</strong>
<a href="{{ '/search' | relative_url }}">search</a></p>
</div>
