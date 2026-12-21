---
title: "Run it in front of an agent"
description: "An agent calls an API, the API rate-limits it, and the bot goes quiet at the worst moment. This is the shortest path from that to a gate: classify the calls, plan them, send them, and keep the deferrals. Forty-two operations become three calls."
author: "Creadev.org"
lang: "en"
date: 2026-12-19
last_modified_at: 2026-12-19
permalink: guides/run-an-agent
layout: default
version: 1.0.0
---

# Run it in front of an agent

An agent's traffic is not a forge's traffic. It is bursts of the same call with different inputs (forty chunks to embed), a few calls that must never merge (two completions are two charges), and one edit that replaces another (the assistant's settings). The engine already answers that shape; this page is the wiring.

## The whole integration

```js
import { openaiAgents } from 'pipestruct/classifiers/openai';
import { planWrites, sendPlan } from 'pipestruct/connectors/github-rest/gate';
import { agentFromFile, budgetsFor } from 'pipestruct/agent';

const agent = agentFromFile('.agents/agents/my-agent.md');

const plan = planWrites(operations, { classifier: openaiAgents });
const result = await sendPlan(plan, (call) => fetch(sendable(call)), {
  budgets: budgetsFor(agent),
  subject: { kind: 'token', value: process.env.OPENAI_API_KEY },
});

// The three lists are the whole contract.
result.sent;          // what reached the API
result.deferred;      // what waits, and until when
plan.cancellations;   // what a newer call superseded and the caller must stop
```

`operations` are plain objects: `{ id, method, path, payload }`. You do not tell the gate what class a call is; the classifier reads the route. If you cannot say what an operation is, it is serial, and serial means it is sent.

## A real run

Forty embeddings for one model, and two completions:

```js
const operations = [
  ...Array.from({ length: 40 }, (_, index) => ({
    id: `chunk-${index}`,
    method: 'POST',
    path: '/v1/embeddings',
    payload: { model: 'text-embedding-3-small', input: `paragraph ${index}` },
  })),
  { id: 'answer-1', method: 'POST', path: '/v1/chat/completions', payload: { model: 'gpt-4o-mini', messages: [] } },
  { id: 'answer-2', method: 'POST', path: '/v1/chat/completions', payload: { model: 'gpt-4o-mini', messages: [] } },
];
```

```text
operations: 42 -> calls: 3
 POST /v1/embeddings weight=40 stands for 40
 POST /v1/chat/completions weight=1 stands for 1
 POST /v1/chat/completions weight=1 stands for 1
sent: 3 deferred: 0 spent: 42
```

Three things to read in that output:

- **Forty became one**, because embeddings are independent: the union is the same answer, and a different model would have been a different key.
- **The two completions stayed two**, because each is an artifact and a charge. Nothing merges them.
- **The spend is 42, not 3.** The embeddings call is billed per input, so it costs forty units of the agent's hourly allowance. A gate that counted calls would have said three.

## The definition is the budget

`budgetsFor(agent)` reads the agent's `gate` block and builds the table: `limit: 5000, window: 1h` becomes one row per token that resets on the hour. A `maxSubjects` that is not a positive integer, or an options object that is not a map, is `bad_usage`, because the table's cap is a refusal and not an eviction. `runPipe({ stage, agent })` refuses a stage the agent did not declare, and `assertProvider` refuses a classifier that is not the one the agent is bound to, so the file and the runtime cannot disagree.

```yaml
gate:
  provider: openai-agents
  subject: token
  stages: [request/before, request/during, request/after]
  budget: { limit: 5000, window: 1h }
```

Validate it before it runs anything:

```bash
pipestruct agent .agents/agents/my-agent.md
pipestruct agents .agents/agents        # every definition, each named
```

## Three rules that are not optional

1. **An id names the action, not the attempt.** Two retries of "embed this document" share an id and the gate will not double-charge; two different documents get different ids and the gate will not merge them. This is the one thing the engine cannot infer.
2. **A deferral is not a failure.** A full budget defers the call for exactly one window. Drop it and you have lost work the caller asked for; send it anyway and you have spent a budget you declared.
3. **If a newer answer supersedes an older one, cancel it.** `plan.cancellations` exists because a streamed generation that lost is still arriving and still billed. The engine names it; your transport has to stop it.

## What this does not do

It does not run the agent. There is no model, no prompt, no tool loop here. Pipestruct sits in the call path and answers four questions about each call: what it is, what it costs, whose limit it spends, and whether it may happen in this stage. An agent runtime that wants those answers puts this in front of its client; the runtime keeps its own job.
