// The worked end-to-end path: a connector shapes the request, a bucket paces it,
// a pipe decides whether it happens, and the caller sends what is left.
//
// The frame never dials, so the transport here queues instead of calling. That
// is not a limitation to work around: it is why a run is reproducible and why a
// test cannot reach the network by accident. `flush` is the only code in this
// example that touches a socket, and it is the caller's.
import github from '../../connectors/github-rest/index.js';
import { createTokenBucket } from '../../services/token-bucket/index.js';
import { createBudget } from '../../src/levers.mjs';
import { runPipe } from '../../src/harness.mjs';
import { createRenderings, resolveRendering } from '../../src/renderings.mjs';

export function createGithubForge({
  token = null,
  base = 'https://api.github.com',
  capacity = 5,
  refillPerSecond = 1,
  now = () => Date.now(),
} = {}) {
  const bucket = createTokenBucket({ capacity, refillPerSecond, now });
  const outbox = [];
  const sent = [];

  const transport = ({ event }) => {
    const request = github.build({ event, base, token });
    outbox.push(request);
    return { ok: true, rendering: 'forge', effect: 'queued', request };
  };

  const run = ({ pack, events, tier = 'private', budget = 20, armedKey = 'github-forge' }) => {
    const renderings = createRenderings({ transport });
    const result = runPipe({
      pack,
      events,
      rendering: resolveRendering(renderings, 'forge', { tier, armedKey }),
      budget: createBudget(budget),
      tier,
      pace: bucket,
    });
    return { ...result, outbox };
  };

  // Sends what the frame decided to send, in the order it decided it. A 304 is
  // a success here: the conditional header did its job and the body was not
  // paid for twice.
  const flush = async ({ fetch: doFetch = globalThis.fetch, drain = true } = {}) => {
    const batch = drain ? outbox.splice(0, outbox.length) : outbox.slice();
    const results = [];
    for (const request of batch) {
      const response = await doFetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body ?? undefined,
      });
      results.push({ url: request.url, status: response.status, notModified: response.status === 304 });
      sent.push(request);
    }
    return results;
  };

  return {
    run,
    flush,
    bucket,
    outbox,
    get sent() {
      return sent.slice();
    },
  };
}
