import { payloadJson, refuse } from './refusals.mjs';
import { assertRendering } from './tiers.mjs';

// Virtual, file and srv never dial. http and forge do, so they are armed
// behind a key and a transport the caller injects. Nothing in this module
// opens a socket of its own.
export function createRenderings({ transport = null, files = new Map() } = {}) {
  const dial = (name, event) => {
    if (typeof transport !== 'function') {
      refuse('unimplemented_transport', `${name} needs an injected transport`);
    }
    return transport({ rendering: name, event });
  };

  return {
    virtual: {
      name: 'virtual',
      dials: false,
      send(event) {
        return { ok: true, rendering: 'virtual', effect: 'recorded', bytes: sizeOf(event) };
      },
    },
    file: {
      name: 'file',
      dials: false,
      send(event) {
        const key = event.key ?? event.id;
        files.set(key, event.payload);
        return { ok: true, rendering: 'file', key };
      },
    },
    srv: {
      name: 'srv',
      dials: false,
      // The stdio worker frame. A real worker reads these lines on stdin.
      send(event) {
        return {
          ok: true,
          rendering: 'srv',
          frame: JSON.stringify({ id: event.id, key: event.key ?? null, op: event.op ?? null }),
        };
      },
    },
    http: { name: 'http', dials: true, send: (event) => dial('http', event) },
    forge: { name: 'forge', dials: true, send: (event) => dial('forge', event) },
  };
}

export function resolveRendering(renderings, name, { tier = 'private', armedKey = null } = {}) {
  const rendering = renderings[name];
  if (!rendering) refuse('unknown_rendering', name);
  assertRendering(tier, name, { dials: rendering.dials });
  if (rendering.dials && !armedKey) refuse('unarmed_rendering', name);
  return rendering;
}

export const DIALING_RENDERINGS = Object.freeze(['http', 'forge']);

// What the virtual rendering records is a size, and a size is a claim about a
// payload a wire could carry: the count goes through the same guard the wire
// does, so a cycle is a refusal naming the event rather than a `TypeError` out
// of `JSON.stringify`.
function sizeOf(event) {
  if (event.payload === undefined || event.payload === null) return 0;
  // The count is the wire's, so it is UTF-8 bytes rather than `.length`, which
  // counts UTF-16 code units and undercounts every non-ASCII payload by half.
  return Buffer.byteLength(
    payloadJson(event.payload, { id: event.id ?? 'an event', where: 'the virtual rendering' }),
    'utf8',
  );
}
