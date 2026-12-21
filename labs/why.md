---
title: Why this exists
status: active
updated: 2026-12-17
audience: maintainers
---

# Why this exists

The shipped documentation deliberately does not name the family. This page does, because it is the record of how the thing was found rather than a description of what it is. The family is a working model, and the first instance of a problem that belongs to anything that talks to a forge at machine speed.

Nobody knows what this is yet. That is normal for a thing that was built to solve one problem and turned out to solve a class. This page is the honest version: what hurt, why the fix did not belong in the thing that hurt, and what the general shape turned out to be.

## The thing that hurt

vant is a memory-first agent OS. Its memory lives in `.this` records, and the obvious place to put records is a git repository, because git already gives you history, sync, immutability and a free backup story.

That is where it goes wrong. An agent that syncs memory as commits is a machine that commits faster than any human workflow was designed for. GitHub does not have one limit, it has a gradient of punishments:

- **The primary limit.** Five thousand authenticated requests an hour. A memory-first agent can spend that on reads alone, and then it cannot do anything at all for the rest of the hour.
- **The secondary limits.** These are the ones nobody plans for, because they are not a number. GitHub's own guidance is to make requests for a single client serially, to not run them concurrently, and to wait at least a second between mutative requests. Violate it and you get a 403 with no budget to inspect, or a 429 with a Retry-After you were not watching for.
- **Abuse detection.** This one does not feel like a limit. It feels like an account that suddenly behaves differently, and it can outlast the run that caused it.
- **CI minutes.** Every commit triggers workflow runs. A thousand commits is a thousand runs, and the bill arrives somewhere else.

A user who points vant at their own repository can damage their account's standing in an afternoon without doing anything malicious and without seeing a single error they understand. That is the failure we set out to prevent.

## Why the fix did not belong in vant

Because the mechanism is not about memory. Every tool that talks to a forge at machine speed has the same problem: agents, scrapers, sync daemons, backup scripts, CI bots, that one cron job someone wrote in 2019. Fixing it inside vant means vant owns a rate limiter, a credential store, a trace format, a test suite and a support burden for all of it, and then the next repo in the family reimplements it slightly differently.

That is not a hypothetical. In this same family, vant has twelve outbound modules and one egress filter, and the filter is wired into one of them. Every module grew where it was needed, and the control that was supposed to be general ended up local. A control that lives inside the thing it is protecting is a control that gets bypassed the first time somebody adds a module.

## Why portable, and why the top of the stack

Portable because the levers are about shape and timing, not meaning. Budget, coalesce, squash and pace do not care whether the payload is a memory record, a container image or a chat message. That is what makes the same mechanism useful to a family of unrelated repos, and it is the reason there is no `vant` in any of the code.

Top of the stack because that is the only position where one policy can cover everything. A chokepoint between the tool and the network sees every call regardless of which tool made it, which means one place to look when something goes wrong, and one place to fix it when the policy is wrong. It also means the tool does not have to be trusted to behave: the frame holds the credential, so the tool cannot spend it directly.

## What it actually is

A portable chokepoint that turns "please be careful with the API" into a policy a machine cannot forget, and leaves a receipt for every call it held back.

The mechanism is four levers, four tiers and a trace:

- **Levers** decide what happens to an event: hold it, merge it, space it, drop it.
- **Tiers** decide who may see it: local, private, staging, public. A tier never widens without a grant.
- **The trace** decides whether you can prove any of it later. Every decision is written before it is acted on, so an audit is a reading of what happened rather than a reconstruction of what someone remembers.

That is the "solid mechanism" part. Not a promise that the tool is careful. A record of what the tool was allowed to do and what it actually did.

## The coverage matrix

The claim is that this prevents a user from wrecking their forge. Here is that claim as a table, so it can be checked rather than believed.

| failure mode | without a chokepoint | what covers it | receipt |
|---|---|---|---|
| spending the hourly budget on reads | the hour ends and nothing works | `pipe-conditional-cache` plus the budget lever | `HELD` on a 304, budget line per forward |
| a mutative burst that trips the secondary limits | a 403 with no number, or a 429 nobody was watching for | `pipe-mutative-pace`: serial, spaced, Retry-After obeyed | `BOUNDED` with the wait it inserted |
| commit storms from incremental sync | a thousand commits, a thousand CI runs | `pipe-write-coalesce` per key, `pipe-tree-squash` per tree | `LEAKED` on the merged ones, with the count |
| a force push racing a human | someone's work disappears | force push is exempt from coalescing on purpose | `LEAKED` with the exemption named |
| a retry loop doubling the calls | cost amplification, and a ban for the pattern | the budget lever, and Retry-After rather than a retry | `BOUNDED` at the limit, not past it |
| a token committed into memory | a credential in a public history, permanent | `pipe-secret-scan` refuses the payload by shape | refusal naming the pattern and the path, never the value |
| a response served without a browser policy | the coreforge class of hole | `pipe-header-policy`, and `srv/http` writing the baseline last | `SHAPED` with the headers it added |
| an extension that wants more than its layer | community code with ambient authority | the layer gate, which reads source and never runs it | `layer_capability`, naming the import |

The gaps in that table are the path, not a footnote:

| gap | what it would take |
|---|---|
| a destructive operation (branch delete, repo delete, history rewrite) has no grant class | a `pipe-destructive-grant` pack, plus a tier that refuses without an explicit grant |
| a credential's scope is not bounded by the frame | a scope-bound connector, so a token cannot reach a repo the instance was not provisioned for |
| content sniffing and redirect bounds are not policies yet | two small packs, each with a test that asserts the refusal |
| the egress inspector still lives in vant | the chokepoint in this repo, which is the whole reason it exists |

## The ladder

Each rung needs less context than the one below it, and that is the test of whether the thing is portable at all.

1. **A vant user who does not want to think about rate limits.** They install it, they point it at their repo, and the defaults are safe. They will never read the trace.
2. **The family.** coreforge, eyestruct, govstruct and memstruct each need one or two policies, not a framework. They get a pack and a tier.
3. **Anyone with an agent and an API key.** This is the rung that is unproven, and it is the one that decides whether this is a product or a very good internal tool. The test is whether someone outside the family can add a pack without asking a question.

Rung three is the honest unknown. Everything below it works because we control both ends. Everything above it works only if the layer model is as legible to a stranger as it is to us, which is why the contribution is three files and a README that states the rule before it describes the module.

## What is in scope, and in what order

The thing has been called four products in one sentence: a CI runner, a gateway, a proxy and a throttler. That is a description of the shape, not the plan. The plan is the order in which each one earns its place, and the order is set by the problem that started this page.

1. **The throttler, the cache and the receipt.** These three are the answer to "a user's account was damaged in an afternoon". A budget per subject and per tenant, a pace that is a bucket and not a sleep, conditional requests so a 304 costs nothing, and a receipt for every decision so the claim "we were under the limit" is a record and not a hope. All three exist. This is the load bearing part and it is the part that stays first.
2. **The gateway and the proxy.** The shape is already here: the connector owns the destination, the token travels with the request, and the request may not name a host. What is missing is a real transport and an upstream table that binds an instance to a repository, so "route this to repo A and never to repo B" becomes expressible.
3. **The CI runner.** A `before` that can stop a pipeline and an `after` that cannot rewrite it is a real thing this engine does, and it is last on purpose. It is the product that creates the most traffic, needs the most privilege and touches the most surface per unit of value, so it is the one that should arrive once the first two have been running under load. Building it first would put the widest surface in front of the least proven core.

The order is not a rejection of the fourth. It is the recognition that a thing that claims four products at once gets judged on the weakest one, and the weakest one is always the newest.

## Where the boundary is

Two sentences that decide how much the rest of this page is worth.

**The pack scan is a review gate.** It reads a file as text and refuses the honest mistake: an import of `node:fs`, a `fetch` where a rendering belongs, a specifier assembled at runtime. It is not a sandbox and it cannot be one, because a static scan can never be complete. Two holes in it were found and closed in one session (#53, #54), and the fact that they were found by trying rather than by reading is the point.

**The worker wire is the boundary.** A pack you did not write runs out of process behind `worker: 1`, where it holds no budget, no trace, no rendering and no state, because none of them are in its process. That is a process boundary and not a rule, and it is the only claim in this repository that survives a determined author. So: a pack from outside the family runs as a worker, by default, and the scan runs as well because a refusal before the process exists is cheaper than a refusal after it.

## What this page is not

It is not a positioning statement, because a positioning statement would claim to know who the customer is. It is a record of what hurt, what we built, what it covers and what it does not. When the answer to "what is this" becomes clear, this page is the raw material for it, and the coverage matrix is the part that will still be true.
