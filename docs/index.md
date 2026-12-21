---
title: "pipestruct"
description: "An engine for extensions that need to do dangerous things safely: a broker for privileged operations, a policy per pipe, and a receipt for every decision."
author: "Creadev.org"
lang: "en"
date: 2026-12-21
last_modified_at: 2026-12-21
nav_order: 1
permalink: /
layout: default
version: 1.0.0
---

# pipestruct

An engine for extensions that need to do dangerous things safely. A broker of privileged operations: an extension asks the frame for the dangerous part and never holds it, and the frame leaves a replayable trace for every decision.

The pattern is the one a phone uses to hand an app a privileged call without handing it root. The app asks, the broker checks the grant, does the dangerous part, and tells the app what happened. Here the frame holds the credential and the socket, the registry says which extension may ask for what, and every answer is a receipt you can read later.

## First run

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

Two writes to one key become one call. The run prints a receipt for each event and the trace of the run, and the default rendering records the call instead of dialing it. [Start here](/pipestruct/start) takes the output apart line by line, then writes a pack of your own.

## Choose your path

| if you are | start with |
| --- | --- |
| new, and want to see it work | [Start here](/pipestruct/start) |
| writing a policy | [Recipes](/pipestruct/recipes) then [Writing a pack](/pipestruct/reference/writing-a-pack) |
| putting it in front of an agent | [In front of an agent](/pipestruct/guides/run-an-agent) and [Classifiers](/pipestruct/reference/classifiers) |
| running the engine itself | [Run it on Node](/pipestruct/guides/run-node) and [The runtime](/pipestruct/reference/runtime) |
| operating a budget or a tenant table | [Tenants](/pipestruct/reference/tenants) and [Records](/pipestruct/reference/records) |
| porting it to another language | [Run it in Python](/pipestruct/guides/run-python), [PHP](/pipestruct/guides/run-php) or [WordPress](/pipestruct/guides/run-wordpress) |
| checking what 1.x will not change | [The stable surface](/pipestruct/reference/stable-surface) |

## What it is

A request goes from A to B through a declared channel, and the channel carries the policy. The engine ships the harness that owns the decisions, six packs that exercise it, two gates that refuse a policy or an extension which breaks the contract, and the records that prove what happened.

It is a mitigation layer and a CI frame before it is anything else. The extensions it is built for are security and QoS: a header policy a consumer cannot forget, a credential stripped before it leaves, a response refused because its CORS pair cannot work, a burst held because the forge will ban it. [What ships](/pipestruct/what/) is the inventory, and [Why a broker](/pipestruct/why/) is the argument.

## The rule that makes it safe

A pipe never dials unless its key is armed. The `http` and `forge` renderings refuse while unarmed, and refuse again when armed without an injected transport. A `staging` run publishes its receipts while being unable to dial. That is the safety invariant, and it is checked before anything else.

The second half is just as load bearing: a throttle that stops everything proves nothing. A budget that runs out defers the work for one window and queues it. It never drops the work silently.

## Exit codes

Exit codes are part of the contract: `0` a decision was held, `1` a finding, `2` a refusal, `70` an engine error, a bug in pipestruct itself that is printed with its stack and never read as a decision. A refusal names a code from `spec/refusals.json` and never invents one, and a file you name that cannot be read, parsed, or written is a refusal with the code its verb owns, not a stack trace.

<div class="crosslinks">
<p><strong>More in these docs:</strong>
<a href="{{ '/start' | relative_url }}">start here</a> ·
<a href="{{ '/recipes' | relative_url }}">recipes</a> ·
<a href="{{ '/faq' | relative_url }}">FAQ</a> ·
<a href="{{ '/reference/pipe-contract' | relative_url }}">the pipe contract</a> ·
<a href="{{ '/search' | relative_url }}">search</a></p>
</div>
