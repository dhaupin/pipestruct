---
title: "Agents"
description: "A boilerplate agent definition: the front matter coreforge's agents already use, plus the gate block that says which provider classifies the agent's writes, what its budget is counted against, and which of the nine stages it may run in."
author: "Creadev.org"
lang: "en"
date: 2026-12-19
last_modified_at: 2026-12-19
permalink: reference/agents
layout: default
version: 1.0.0
---

# Agents

An agent definition is the smallest artifact that says what an agent is allowed to do. The shape is Markdown with YAML front matter, the same one `.agents/agents/*.md` uses (an OpenHands convention that coreforge adopted), so an agent written for one project is legible to the other. Pipestruct adds one block to it: the **gate**.

`agents/pipestruct-gatekeeper.md` is the shipped boilerplate, and `pipestruct agent <file.md>` validates any definition against the same schema. `pipestruct agentSchema` prints the schema as data.

## The front matter

```yaml
---
name: pipestruct-gatekeeper
description: >
  What the agent does, in a sentence or three. <example> tags are triggers.
tools:
  - file_editor
  - terminal
  - task_tracker
model: inherit
permission_mode: confirm_risky
color: teal
gate:
  provider: github-rest
  subject: token
  stages:
    - request/before
    - request/during
    - request/after
  budget:
    limit: 5000
    window: 1h
---
```

| field | required | rule |
|---|---|---|
| `name` | yes | a slug: `^[a-z0-9][a-z0-9-]{0,63}$` |
| `description` | yes | non-empty; `<example>` tags must be balanced, because a half-open trigger is a prompt bug |
| `tools` | yes | non-empty, unique, and every entry in `spec/agent-tools.json` |
| `model` | no | default `inherit` |
| `permission_mode` | no | `confirm_risky` (default), `always_ask`, `never_ask` |
| `color` | no | any label |
| `gate` | no | see below |

The schema is **closed**: an unknown key is a refusal, not a comment. A field nobody reads is a promise nobody keeps, and the point of a boilerplate is that a copy of it is already correct. The closure is over the fields the file actually writes: the parser builds a null-prototype map, so a key named `__proto__` is an unknown key rather than a prototype, and a field inherited from an object prototype is not a field the schema accepts.

## The gate block

The gate is the part pipestruct adds, and every field in it is read by something real:

| field | read by | refusal if wrong |
|---|---|---|
| `provider` | the classifier: `github-rest`, `stripe-rest`, `openai-agents`, or yours | names no provider |
| `subject` | `createSubjectBudgets`: what the limit is counted against (`token`, `channel`, `account`, `address`, `session`) | not in the vocabulary |
| `stages` | `createStage` and `runPipe`: where the agent's calls may happen | not one of the nine |
| `budget.limit` / `budget.window` | the subject's row: a positive integer over `30s`, `5m`, `1h`, `1d` | not a positive integer, or not a duration |

A stage name in a definition is checked against the same nine the runtime enforces, so an agent cannot declare `request/later` and be believed. An agent with no `gate` is an agent with no budget, which is a legitimate (if trusting) way to run. The gate refusals name an agent, a classifier, a tool, a stage and a permission mode through `show`, so a `Symbol` in any of them is `bad_manifest` rather than a `TypeError` out of the sentence that explains it.

## What the JSON Schema is for

`schemas/agent.json` is the same schema as a JSON Schema document, for hosts that validate before pipestruct is in the loop - an editor, a CI job, another tool in the family. The two readers cannot drift: `test/agent-schema.test.mjs` asserts the schema's tool, stage, subject and permission vocabularies are exactly the ones the validator uses.

## Why this is the fourth thing and not the first

The engine classifies writes, plans calls, counts budgets, and enforces stages. An agent definition is what *binds* those four to a named agent: this agent, calling this provider, spending from this subject, in these stages. That is why it belongs beside the providers rather than in a separate product - it is the same four answers, written down once, in a file a person can read.

`labs/agent-surface.md` is the design note. Both extensions it proposed have shipped (`rule.weight` and `abort`), and the shipped `openai-agents` provider uses `abort` on a chat completion that names its conversation, so a newer turn cancels the one still streaming. The fan-out guidance is code now: `pipestruct fanout --action <id> <trace.json>...` writes one `fanout` record for the attempts that share an action id, with the most severe attempt as the action and every trace named by hash. The id discipline is still the caller's claim: an id names the action, not the attempt, and the engine refuses an action with no attempt rather than guessing.
