# The agent surface

> Somebody installs pipestruct two days after we release it, points their dental-receptionist bot's flow at it, and asks: "how do I use this with my agent ABC calling XYZ?" This page is the answer we want to have ready, and the part we have not built yet is written down as a proposal rather than pretended.

## Why agents are the next surface, not a different product

The engine answers three questions about any write: what is its identity, what does it spend, and where may it act. None of those three mentions a forge. A completion is a write with a fresh identity and a bill; an embedding batch is a union; a thread append is additive; an assistant's settings are last-write-wins. That is the same four classes, in a different industry.

The proof is `classifiers/openai.mjs`, and it is a provider file, not an engine change:

| agent operation | class | why |
|---|---|---|
| `POST /v1/embeddings` | `squashable`, keyed `embeddings:{model}` | independent vectors; N inputs are one call with the union, and a different model is a different vector space so it never merges across |
| `POST /v1/threads/{id}/messages` | `squashable`, keyed `messages:{id}` | append-only; N appends are one call with the union |
| `POST /v1/vector_stores/{id}/files` | `squashable` | additive |
| `PATCH /v1/assistants/{id}` | `coalescible` | replaced whole; only the last settings survive |
| `DELETE /v1/threads/{id}` | `coalescible` | idempotent; the last delete is the same as the first |
| `POST /v1/chat/completions`, `/v1/responses`, `/v1/threads/{id}/runs` | `serial` | a fresh billable artifact; a repeat is a second charge |
| `GET` anything | `read` | free-ish, and never spends the write budget |

`test/agent-classifier.test.mjs` proves it: forty embedding calls become one, two completions stay two, an assistant edit names the one it superseded, and an unrecognised route is serial.

## What agents need that forges do not

Three things. Two are proposals, and the third is a warning.

### 1. Cost is not a call (proposal: `rule.weight`)

A forge charges a call. An agent API charges *tokens*, and one call can cost a thousand times another. A budget that counts calls is a budget that lets a bot spend its month's allowance in twenty requests.

Proposed shape, deliberately small:

```js
{ methods: ['POST'], pattern: /^\/v1\/embeddings$/, class: OP_CLASS.SQUASHABLE,
  weight: (match, query, operation) => operation.payload.input.length,  // inputs, not tokens
  key: ..., why: ... }
```

- `weight` is a positive integer or a function returning one; the default is 1, so every existing provider is unchanged.
- A `serial` call spends its own weight. A `squashable` merge spends the **sum** of its parts, because the merged call does all the parts' work. A `coalescible` merge spends the **last** one, because the earlier ones never happen.
- `sendPlan` spends `call.weight` from the subject's row instead of 1.

The honest limit: a pre-flight token estimate is a guess, and a gate that bills on a guess will either over-throttle or under-throttle. Counting *inputs* is exact and is the unit the caller already knows. Token accounting belongs after the response, in the receipt, not before the call.

### 2. A newer answer supersedes an in-flight one (shipped in `classifiers/openai.mjs`)

The classic agent burst is not two edits of one field; it is a user typing again while a generation is streaming. Last-write-wins is *not* the right semantic there, because the earlier generation has already been paid for and its tokens are still arriving. What is wanted is: the older call is superseded **and cancelled**.

```js
{ methods: ['POST'], pattern: /^\/v1\/chat\/completions$/, class: OP_CLASS.COALESCible,
  abort: true, key: (m, q, op) => `turn:${op.payload.conversation}`, why: 'a newer turn supersedes the older one' }
```

`abort: true` means the plan's `superseded` list is also a **cancellation list**, and the connector is responsible for making the cancellation happen (an `AbortController` for a local client, a cancel endpoint where the service has one). The engine's contribution is that the supersession is *named* rather than implied, which is the same tooth the rest of the gate has: nothing disappears silently, including a cancelled generation.

This is the one place where the four classes are not quite enough, and the honest way to say it is: `coalescible` with `abort` is "last write wins *and* the losers are stopped", which is a strictly stronger promise than the forge case and needs its own test.

The shipped `openai-agents` provider now carries it: a `POST /v1/chat/completions` that names its `conversation` is a coalescible turn with `abort`, and one that does not is serial, because two unnamed completions are two charges. The `when` predicate is what lets one route carry both classes; `test/agent-classifier.test.mjs` and `test/classifier-when.test.mjs` hold the cancellation and the fall-through.

### 3. Fan-out is where an agent becomes a swarm (shipped as `pipestruct fanout`)

One logical action ("answer this patient") can become forty tool calls, each with its own budget, its own retry, and its own chance to be a duplicate. The engine handles the fan-out *if the caller presents it as operations*: the plan merges what is mergeable and paces the rest. What it cannot do is know that two tool calls are the same action, unless the caller says so with an id.

So the guidance for the dental bot is one sentence: **give each tool call an id that names the action, not the attempt.** Two attempts at the same action share an id and the gate will not double-charge; two different actions get different ids and the gate will not merge them. That is the same discipline as the declared identity in the Stripe provider, and it is the difference between a bot that is careful and a bot that is lucky.

The warning became code in 1.0.0: `pipestruct fanout --action <id> <trace.json>...` writes a `fanout` record whose body names every attempt by the hash of its trace, and whose `meta.action` is the most severe any attempt reached. The id rule is enforced where it can be: the action id must be a non-empty id of letters, digits, dot, underscore, colon or dash, and the verb refuses an action with no attempt. Whether two traces really are the same action is still the caller's claim, because only the caller knows.

## What coreforge may already answer

Open questions I would rather settle with coreforge than invent twice:

1. **Does coreforge already have a cost/weight notion** for provider calls (tokens, credits, units)? If yes, the weight shape should be theirs, not ours, so a coreforge consumer does not need a translation layer.
2. **Does coreforge model a conversation as a subject?** `session` is in the subject vocabulary and it is the dangerous one: a per-session budget is right for a consumer chatbot and wrong for a batch job, and getting it wrong means a busy patient starves a quiet one.
3. **Is there a cancellation primitive** in coreforge's flow model, or is abort ours to define?

Until those come back, the engine ships the mapping that does not depend on the answers (the provider above), and the two proposals stay proposals.

## What this page is not

Not a promise that pipestruct runs an agent. It is a gate in front of the calls an agent makes, with the same four classes and the same teeth. An agent runtime that wants budgets, merges, and refusals can put pipestruct in the call path today; the two proposals above are what makes it *correct* for token-priced APIs rather than merely *careful*.
