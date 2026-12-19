# connectors

The only layer that dials. A connector shapes a request and hands it to the
transport the frame injected. It never opens a socket itself, never reads a
credential off disk, and never keeps one between calls.

A connector may not read a file and may not schedule. Holding state across
events is a `services/` job, and a connector that tries to is refused.

Required layer. See [extension-layers](../../docs/reference/extension-layers.md).

## `github-rest`

Two jobs, one layer. `index.js` shapes a request and hands it to the transport
the frame injected: conditional headers come from the event, so a `304` costs
no quota, and the token is passed in by the caller.

`classify.js` answers the question the packs cannot: **may this write be
merged, squashed, or must it happen?** The engine and its other providers live
in `src/classify.mjs` and `classifiers/`; this file is GitHub's face on them,
and `docs/reference/classifiers.md` says why the engine is not shaped around
GitHub. A brain writing state to a forge is many
writes a second against a service that reads that as abuse, and the difference
between coalescing an issue edit and coalescing a comment is the difference
between staying under the limit and being told to wait.

| class | GitHub operations | why |
|---|---|---|
| `read` | `GET`, `HEAD` | repeating it is free, and a conditional request costs nothing |
| `squashable` | `POST .../issues/{n}/labels` | adding labels is additive, so N adds are one call carrying the union |
| `coalescible` | issue and pull request edits, file writes, a label set replaced whole, one label removed, lock and unlock | last write wins on the key |
| `serial` | issue and comment creation, pull requests, reviews, check runs, commit statuses, merges, workflow dispatches, releases, refs and tags | every call is an artifact |

Each class comes with the key it acts on, because a class without a key cannot
be applied: `coalescible` says the intermediate writes may go, and the key says
which writes are the same write. Endpoints that look alike do not share a key.
Replacing a label set and adding to one are two keys, so a replace followed by
an add stays two calls in order instead of one that loses the replace. A file
write is keyed by the ref it targets, so `?ref=main` and `?ref=feature` never
merge. A read and a serial write have no key, because nothing merges them.

An unrecognised write is `serial`. That is the safe direction: a slow write is a
latency problem, a dropped write is a lost comment, issue or release.

`retryAfterOf(response)` reads the forge's own backoff, in seconds, from
`retry-after`, or from `x-ratelimit-remaining: 0` and the `x-ratelimit-reset`
epoch. Put the number on the event as `payload.retryAfter` and
`pipe-mutative-pace` waits that long instead of its local interval: the forge's
number wins, because it is the only one that knows.

```js
import { classifyOperation, retryAfterOf } from './classify.js';

const { class: opClass, key } = classifyOperation({ method: 'PATCH', path: '/repos/o/r/issues/1' });
// opClass 'coalescible', key 'issue:o/r#1'
const wait = retryAfterOf(response); // 30, or null when it was not a throttle
```

## The gate

`gate.js` is the two halves that make the classes do something.

`planWrites(operations)` takes a burst of logical operations and returns the
calls the forge will actually receive: squashable writes grouped and squashed,
coalescible writes merged per key, serial writes paced, reads set aside so they
never spend the content budget. Nothing is dropped. Every input id is either in
a call's `from` list or named in `superseded`, which is what makes the merge
auditable rather than a silent discard.

`sendPlan(plan, transport)` makes the calls and turns a throttle into a
deferral carrying the forge's number. A deferral always outlives the wait it
was given, so a queue cannot expire an event before the forge said to retry it.

```js
import { planWrites, sendPlan } from './gate.js';

const plan = planWrites(operations, { intervalMs: 1000 });
const { sent, deferred } = await sendPlan(plan, (call) => fetch(call.op.method, call.op.path));
```

`test/gate-conformance.test.mjs` drives a burst of forty operations through it:
forty operations become twenty calls, five of them reads, eleven superseded and
named, two force pushes that stay two calls, and a `403` with `retry-after: 42`
that defers seventeen calls with exactly forty-two seconds on each.

