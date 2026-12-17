---
title: "pipestruct"
description: "pipestruct is the pipe: a request goes from A to B through a declared channel, and the channel carries the policy. One zero-dependency harness that throttles, coalesces, squashes, paces and budgets traffic, renders the same pipe as a virtual channel, an HTTP call, a forge API call, a local write or an out-of-process worker, and emits a receipt for every decision. It is a broker of privileged operations, a router across adapters, an outbound firewall, and a gate that turns a recorded trace into a verdict. Extensions ask the frame for the dangerous part and never hold it themselves."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 1
permalink: /
layout: default
version: 0.1.0
---
# pipestruct

An engine for extensions that need privileged operations. The frame holds the credential, routes and paces the calls, and leaves a replayable trace for every decision.

```bash
# documented usage here (keep this line honest: usage in docs must match the CLI)
```

The release ladder: 0.9.x is manual npm; 1.0.0 flips OIDC trusted publishing (publish.yml refuses 0.x versions). See DEPLOY.md in the repo.

<div class="crosslinks">
<p><strong>More in these docs:</strong>
<a href="{{ '/search/' | relative_url }}">search</a></p>
</div>
