import { assertOptions, errorText, payloadJson, refuse, show } from './refusals.mjs';
import { copyFrozen } from './copy.mjs';
import { assertRendering } from './tiers.mjs';

// Virtual, file and srv never dial. http and forge do, so they are armed
// behind a key and a transport the caller injects. Nothing in this module
// opens a socket of its own.
export function createRenderings(options = {}) {
  const { transport = null, files = new Map() } = assertOptions(options, 'createRenderings');
  // A caller supplies the file map, so it is a declaration and it is checked.
  // `files.set` on a null is a TypeError from the rendering that writes.
  if (!files || typeof files.set !== 'function' || typeof files.get !== 'function') {
    refuse('bad_usage', 'a files rendering needs a map with set() and get()');
  }
  const dial = (name, event) => {
    if (typeof transport !== 'function') {
      refuse('unimplemented_transport', `${name} needs an injected transport`);
    }
    return transport({ rendering: name, event });
  };

  return Object.freeze({
    virtual: Object.freeze({
      name: 'virtual',
      dials: false,
      send(event) {
        return { ok: true, rendering: 'virtual', effect: 'recorded', bytes: sizeOf(event) };
      },
    }),
    file: Object.freeze({
      name: 'file',
      dials: false,
      send(event) {
        if (!event || typeof event !== 'object') refuse('bad_event', 'the file rendering needs an event');
        const key = event.key ?? event.id;
        if (typeof key !== 'string' || key.length === 0) {
          refuse('bad_event', 'the file rendering names its write with a key or an event id');
        }
        // The map is the caller's, so the value it keeps is the copy. A later
        // mutation of the event's payload cannot rewrite what the rendering
        // recorded.
        files.set(key, copyFrozen(event.payload));
        return { ok: true, rendering: 'file', key };
      },
    }),
    srv: Object.freeze({
      name: 'srv',
      dials: false,
      // The stdio worker frame. A real worker reads these lines on stdin.
      send(event) {
        if (!event || typeof event !== 'object') refuse('bad_event', 'the srv rendering needs an event');
        return {
          ok: true,
          rendering: 'srv',
          frame: payloadJson(
            { id: event.id ?? null, key: event.key ?? null, op: event.op ?? null },
            { id: event.id ?? 'an event', where: 'the srv frame' },
          ),
        };
      },
    }),
    http: Object.freeze({ name: 'http', dials: true, send: (event) => dial('http', event) }),
    forge: Object.freeze({ name: 'forge', dials: true, send: (event) => dial('forge', event) }),
  });
}

export function resolveRendering(renderings, name, options = {}) {
  const { tier = 'private', armedKey = null } = assertOptions(options, 'resolveRendering');
  if (!renderings || typeof renderings !== 'object') refuse('unknown_rendering', show(name));
  // A name is a property key, and an object that cannot become a primitive
  // throws out of `hasOwnProperty` before the refusal can name it.
  if (typeof name !== 'string' || name.length === 0) refuse('unknown_rendering', show(name));
  let hasName;
  let rendering;
  try {
    hasName = Object.prototype.hasOwnProperty.call(renderings, name);
    rendering = hasName ? renderings[name] : undefined;
  } catch (error) {
    refuse('unknown_rendering', `${show(name)} could not be read: ${errorText(error)}`);
  }
  if (!hasName) refuse('unknown_rendering', show(name));
  if (!rendering || typeof rendering !== 'object') refuse('unknown_rendering', show(name));
  let dials;
  let send;
  try {
    dials = rendering.dials;
    send = rendering.send;
  } catch (error) {
    refuse('unknown_rendering', `${name}: ${errorText(error)}`);
  }
  if (typeof send !== 'function') refuse('unknown_rendering', show(name));
  // `dials` is read once and the copy is what the caller gets. A stateful
  // getter could otherwise answer `false` to the staging gate and `true` to
  // the unarmed check, and an armed staging run would receive a rendering the
  // tier forbids.
  assertRendering(tier, name, { dials });
  if (dials && !armedKey) refuse('unarmed_rendering', name);
  return Object.freeze({ name, dials, send });
}

export const DIALING_RENDERINGS = Object.freeze(['http', 'forge']);

// What the virtual rendering records is a size, and a size is a claim about a
// payload a wire could carry: the count goes through the same guard the wire
// does, so a cycle is a refusal naming the event rather than a `TypeError` out
// of `JSON.stringify`.
function sizeOf(event) {
  if (!event || typeof event !== 'object') refuse('bad_event', 'the virtual rendering needs an event');
  if (event.payload === undefined || event.payload === null) return 0;
  // The count is the wire's, so it is UTF-8 bytes rather than `.length`, which
  // counts UTF-16 code units and undercounts every non-ASCII payload by half.
  return Buffer.byteLength(
    payloadJson(event.payload, { id: event.id ?? 'an event', where: 'the virtual rendering' }),
    'utf8',
  );
}
