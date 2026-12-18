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
merged, squashed, or must it happen?** A brain writing state to a forge is many
writes a second against a service that reads that as abuse, and the difference
between coalescing an issue edit and coalescing a comment is the difference
between staying under the limit and being told to wait.

| class | GitHub operations | why |
|---|---|---|
| `read` | `GET`, `HEAD` | repeating it is free, and a conditional request costs nothing |
| `squashable` | `PUT .../issues/{n}/labels` | the call replaces the whole set, so N adds are one call |
| `coalescible` | issue and pull request edits, file writes, label adds and removes, lock and unlock | last write wins on the key |
| `serial` | issue and comment creation, pull requests, merges, workflow dispatches, releases, ref updates | every call is an artifact |

An unrecognised write is `serial`. That is the safe direction: a slow write is a
latency problem, a dropped write is a lost comment, issue or release.

`retryAfterOf(response)` reads the forge's own backoff, in seconds, from
`retry-after`, or from `x-ratelimit-remaining: 0` and the `x-ratelimit-reset`
epoch. Put the number on the event as `payload.retryAfter` and
`pipe-mutative-pace` waits that long instead of its local interval: the forge's
number wins, because it is the only one that knows.

```js
import { classifyOperation, retryAfterOf } from './classify.js';

const { class: opClass } = classifyOperation({ method: 'PATCH', path: '/repos/o/r/issues/1' });
const wait = retryAfterOf(response); // 30, or null when it was not a throttle
```

