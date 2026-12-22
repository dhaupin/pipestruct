# Pipestruct Marketing and Adoption: Product Requirements Document

**Version:** 0.1 **Branch:** staging **Date:** 2026-12-17 **Status:** drafted, pending owner approval **Companion:** `labs/plan.md` (roadmap), `docs/reference/classifiers.md` (the normative page)

---

## 1. Goal

The engine is real and the docs are honest, which is the easy half. This PRD pre-makes the decisions for the three audiences that would use it, so a lane ships as one pass instead of three arguments. Every claim below is checkable against a file or a test, because the project's own credibility is the product.

**Non-goals up front:** no paid channels, no blog cadence, no demo video, no "AI-powered" anything. The sales motion is the repo and one good sentence.

## 2. The hook

The line the whole thing hangs on:

> **It knows which of your writes are the same write.**

That is the creepy one, and it is the true one. A comment and an edit are both "a write" to every proxy on earth. Pipestruct is the only thing in the path that can tell them apart, so it can merge one and must not merge the other. Everything else (the gate, the budgets, the deferrals) is downstream of that one distinction.

The structural line, for anyone who stays past the hook:

> **Clay with teeth.** The rules are data, so your service is a file. The invariants are not, so a rule that could lose a write is refused before it runs.

Both lines are verifiable: the first by `classifiers/github-rest.mjs` and `classifiers/stripe.mjs`, the second by `test/classify-core.test.mjs`, which tries to write each forbidden rule and expects the refusal.

## 3. Three lanes

| | Hobbyist | Developer | Enterprise and agent |
|---|---|---|---|
| **Who** | has a script, a scraper, or a bot that keeps getting told to wait | builds a tool, an agent, or a CI job against somebody's API | runs many agents against one account and has to answer for them |
| **What hurts** | the 403 arrives at 2am, the run dies, and the fix is guesswork | rate limits are a cross-cutting concern in every module they write | no audit trail, no per-agent budget, and one runaway agent bans the org |
| **The one line** | "Your bot writes forty things. The forge sees twenty calls." | "Four classes, one identity question, and a gate that refuses to lose a write." | "Every call has a receipt, every budget has a subject, and the forge's own number wins." |
| **The proof** | the forty-to-twenty conformance case, printed | `classify()` plus `explain()` in ten lines | the ledger, the trace, the refusal vocabulary |
| **What they install** | one command, defaults, no config | the package, one provider file | the package, policy as data, their own stages |
| **What they never read** | the engine | the nine stages | the hobbyist lane |
| **What we must not say** | "never get banned" | "handles every API" | "guaranteed compliant" |

### Hobbyist

The whole pitch is the ratio and the absence of configuration. Forty writes in, twenty calls out, eleven of them named as superseded rather than dropped, and the forge's `retry-after` honoured instead of slept-through. The failure mode we remove is not "being slow", it is "waking up to a dead run and a 403 you cannot explain".

What this lane needs, in order: a one-command install, a default that is safe with no config, and a refusal message that says what happened. That last one is why the refusal vocabulary exists and why `explain()` returns a sentence instead of an enum.

### Developer

This lane arrives with a service in mind. They get the four classes, the identity question, and a provider file they can write in an afternoon. The hook is that the hard part is already decided: the default is serial, a merge must name its identity, and the gate does the squashing and pacing they were about to write badly.

What this lane needs: the classifier as a library with no runtime dependencies, the gate as an optional consumer, and one page that says why `POST` is not a class. `docs/reference/classifiers.md` is that page.

### Enterprise and agent

The buyer here is not a person, it is an operator with a fleet and a compliance question. The answer is three things: a budget per subject rather than per process, a receipt for every call that names who spent what, and a deferral that cannot expire before the forge said to retry. All three are properties of the engine, not features bolted on, which is why the lane is credible today and not after a rewrite.

The teeth matter most here. "Policy as data" is only reassuring if the data cannot express something dangerous, and that is exactly the invariant set: an unrecognised write is serial, a merge must name its key, a stateful regex is refused.

## 4. The line we do not cross

Pipestruct makes a client **respect** a limit, not **evade** one. The engine reads the forge's own `retry-after`, defers, and reports what it did. It never rotates identities, never shards a token to multiply a quota, and never hides a refusal. Marketing copy follows the code: "fewer calls, honestly accounted", never "ban-proof" or "limit bypass". A lane that needs the other framing is a lane we do not want, and saying so now saves an argument later.

## 5. Funnel, per lane

```
repo / one sentence
   │  hobbyist: the ratio
   │  developer: the four classes
   │  enterprise: the receipt
   ▼
one command, or one provider file, or one policy
   ▼
the proof they can run themselves
   ▼
"what did it actually send?"  ← planWrites(), printed
```

Rule: a lane's copy may only point downstream. Nothing on the hobbyist surface may assume the developer surface was read, and nothing on the developer surface may assume the enterprise one.

## 6. Decisions this PRD pre-makes

- The hook is "it knows which of your writes are the same write", not a feature list.
- "Clay with teeth" is the structural line and may only appear next to the file and the test that prove it.
- Three lanes, three proofs, no shared hero copy. A single hero that serves all three serves none.
- No lane claims a capability the tests do not exercise. Per-subject budgets landed (`createSubjectBudgets`, `classifier.subject`, `test/subject-budget.test.mjs`, and three tokens through the week soak), so the enterprise lane may claim them - by naming the test, not by asserting the adjective.

## 7. Choose your own adventure (the honest section)

Pipestruct is dual-use and the PRD will not pretend otherwise. The same engine that keeps a fleet inside a forge's limits can be pointed at the limits instead of at the work: hold the budget at the ceiling, retry on the forge's own `retry-after`, spread across tokens, and a client can be a nuisance with unusually good manners. We cannot prevent that, and a README that claims to would be lying to the reader and to ourselves.

What we can do is be specific about which side of the line the tool is on, and make the honest reading the easiest one to find.

**Where we stand.** We are white hat. Our work introduces its own gates - the classifier, the budget, the deferral, the refusal - and puts them in front of the forge's gates rather than through them. "Bypass" in our vocabulary means an internal seam (an injector, a shim, a proxy hop), never a forge's limit or a customer's consent. A project that removes the forge's limits is not this project with different settings; it is a different project.

**What the code does about it.** Three things, and they are testable rather than aspirational:

1. `backoffFromHeaders` reads the forge's `retry-after` and defers for exactly that long. It never shortens the wait and never retries early. A `403` becomes time, not a workaround.
2. A plan refuses to merge two writes without a named identity, so the engine's speed never comes from quietly dropping someone's work.
3. The default when the classifier cannot decide is the safe one: serial, one call at a time. Speed is what you opt into after the rules prove the write is replaceable.

**The choose-your-own-adventure framing.** Every lane page ends with the same short block, in the lane's own voice, naming the two paths plainly:

> This engine makes a client *respect* a limit: it counts what it spends, waits when told, and refuses when a write would be lost. If what you want is to *evade* a limit, this is the wrong tool, and we would rather you knew that before installing it than after. If you are building an agent that writes a lot, quickly, and you want it to stay a good citizen of every API it touches - that is the whole product.

**Copy rules that follow from this:**

- No lane may say "ban-proof", "unlimited", "bypass limits", or "never rate-limited". The engine's honest promise is the opposite: you will be limited, and you will handle it well.
- The hobbyist lane may say "your agent stops getting 403s and starts getting work done". It may not say "never get 403s again".
- The enterprise lane sells the audit trail (every call, its class, its key, its supersession) and the refusal log, because compliance is the buyer's real question and the honest answer is also the strongest one.
- Where the tool is genuinely useful to a grey-hat reader, we say so once, in this section, rather than hinting at it in the funnels. A document that names the risk is harder to misread than one that omits it.

**One sentence for the site footer, because it is true and it is short:**

> Pipestruct is a good-citizen layer for API clients. It makes your agent count, wait, and refuse. It does not remove anyone's limits, including the ones that protect the services you depend on.
