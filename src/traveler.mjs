import { randomBytes } from 'node:crypto';
import { existsSync, renameSync, statSync, unlinkSync } from 'node:fs';

import { createFabric } from './fabric.mjs';
import { PipeRefusal, assertOptions, readJsonFile, refuse, show, writeBytesFile, errorText } from './refusals.mjs';

// A traveler is the label a receipt names. In memory it dies with the process,
// so a receipt could say "somebody" but never "tenant-a" across a restart. A
// traveler document is that label written down: the id, the layer, the groups,
// and the registry those groups are read against, so the same file makes the
// same tenant in every process that opens it.
//
// The registry travels inside the document rather than beside it. Two files
// that have to agree are two files that can disagree, and the failure would be
// a traveler granted by one registry and named by another.

export const TRAVELER_SCHEMA = 'traveler: 1';

export function travelerDocument(traveler, options = {}) {
  const { registry, revoked = false } = assertOptions(options, 'travelerDocument');
  if (!traveler || typeof traveler.id !== 'string' || traveler.id.length === 0) {
    refuse('unknown_traveler', 'a document needs a traveler');
  }
  if (typeof traveler.layer !== 'string' || !Array.isArray(traveler.groups) || traveler.groups.some((group) => typeof group !== 'string' || !group)) {
    refuse('schema_violation', 'a document needs a layer and a list of group names');
  }
  if (!registry || typeof registry !== 'object' || Array.isArray(registry)) {
    refuse('schema_violation', 'a traveler document carries the registry it is read against');
  }
  if (typeof revoked !== 'boolean') {
    refuse('schema_violation', `a traveler document's revoked is true or false, got ${show(revoked)}`);
  }
  return {
    traveler: TRAVELER_SCHEMA,
    id: traveler.id,
    layer: traveler.layer,
    groups: [...traveler.groups],
    revoked,
    registry,
  };
}

export function saveTraveler(path, document) {
  if (typeof path !== 'string' || path.length === 0) {
    refuse('bad_usage', 'a traveler document names its file path');
  }
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    refuse('schema_violation', 'a traveler document is an object');
  }
  let body;
  try {
    const json = JSON.stringify(document, null, 2);
    if (json === undefined) refuse('schema_violation', 'a traveler document cannot be serialized');
    body = `${json}\n`;
  } catch (error) {
    if (error instanceof PipeRefusal) throw error;
    refuse('schema_violation', `a traveler document cannot be serialized: ${errorText(error)}`);
  }
  // Write then rename, so a crash mid-write leaves the previous document rather
  // than a truncated one that would read as corrupt on the next start. A temp
  // path per writer, because two processes can save the same traveler.
  const temp = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  writeBytesFile(temp, body);
  try {
    renameSync(temp, path);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      // the rename failed; a stray temp file is the second problem
    }
    refuse('bad_usage', `${path}: ${error?.code ?? errorText(error)}`);
  }
  return path;
}

export function loadTravelerDocument(path) {
  if (typeof path !== 'string' || path.length === 0) refuse('bad_usage', 'a traveler document names its file path');
  if (!existsSync(path)) refuse('traveler_missing', path);
  // The same bounded regular-file read as every other JSON door: a traveler
  // document is input, and a FIFO or a device named as one must not park or
  // stream the process that is trying to check its own authority.
  const parsed = readJsonFile(path, 'traveler_corrupt', { noFollow: true }).value;
  if (parsed?.traveler !== TRAVELER_SCHEMA) {
    const found = parsed?.traveler === undefined ? 'nothing' : show(parsed.traveler);
    refuse('traveler_corrupt', `${path}: expected ${TRAVELER_SCHEMA}, got ${found}`);
  }
  // A revoked traveler is refused at load, not after it has decided something.
  // Revocation that arrives late is revocation that arrived after the spend.
  // The flag is a boolean, and a document that wrote `"true"` or `1` is
  // malformed rather than revoked: reading only `=== true` would load a
  // document its author meant to revoke and say nothing.
  if (parsed.revoked !== undefined && typeof parsed.revoked !== 'boolean') {
    refuse('traveler_corrupt', `${path}: revoked must be true or false, got ${JSON.stringify(parsed.revoked)}`);
  }
  if (parsed.revoked === true) refuse('revoked', `${path}: ${show(parsed.id)}`);
  if (typeof parsed.id !== 'string' || parsed.id.length === 0) {
    refuse('traveler_corrupt', `${path}: no id`);
  }
  if (!parsed.registry || typeof parsed.registry !== 'object') {
    refuse('traveler_corrupt', `${path}: no registry`);
  }
  return parsed;
}

// The document becomes a fabric and a traveler, through the same checks as
// declaring by hand. A document cannot arrive with a grant the vocabulary does
// not allow, because it is loaded by the code that refuses those.
export function initTraveler(document) {
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    refuse('schema_violation', 'a traveler document is an object');
  }
  let ownDocument;
  try {
    ownDocument = { ...document };
  } catch (error) {
    refuse('schema_violation', `a traveler document could not be read: ${errorText(error)}`);
  }
  if (!ownDocument.registry || typeof ownDocument.registry !== 'object' || Array.isArray(ownDocument.registry)) {
    refuse('schema_violation', 'a traveler document carries a registry object');
  }
  const fabric = createFabric().load({ document: ownDocument.registry });
  // A document that omits its groups holds none; a document that writes
  // `"groups": null` is malformed, and the fabric refuses it by name rather
  // than reading a broken field as an empty one.
  const traveler = fabric.init({
    id: ownDocument.id,
    layer: ownDocument.layer,
    groups: ownDocument.groups === undefined ? [] : ownDocument.groups,
  });
  return { fabric, traveler };
}

export function loadTraveler(path) {
  return initTraveler(loadTravelerDocument(path));
}

// A document that is loaded once is a label, not a control: a process that
// runs for an hour keeps the authority it read at the start, and revocation
// waits for the next restart. A guard re-reads the document and refuses when
// it stops agreeing with the handle in hand.
//
// The check is bounded rather than continuous, and it fails closed. Authority
// that the document took away cannot be taken out of a handle already handed
// out, so the run stops instead of continuing on a grant the file no longer
// carries. That is the only direction that is honest.
export function watchTraveler(options = {}) {
  const { traveler, path, intervalMs = 1000, clock = () => Date.now() } = assertOptions(options, 'watchTraveler');
  if (!traveler || typeof traveler !== 'object') {
    refuse('unknown_traveler', 'a guard watches a traveler handle');
  }
  // The handle is read once. A stateful permissions getter could otherwise
  // answer a broad list to the shape check and a narrow one to the comparison,
  // and a revoked grant would pass the guard unseen.
  let travelerId;
  let travelerLayer;
  let permissions;
  let objects;
  try {
    travelerId = traveler.id;
    travelerLayer = traveler.layer;
    permissions = traveler.permissions;
    objects = traveler.objects;
  } catch (error) {
    refuse('unknown_traveler', `a guard could not read its traveler: ${errorText(error)}`);
  }
  if (typeof travelerId !== 'string' || !travelerId
    || typeof travelerLayer !== 'string' || !Array.isArray(permissions) || !Array.isArray(objects)) {
    refuse('unknown_traveler', 'a guard watches a traveler handle');
  }
  permissions = Object.freeze([...permissions]);
  objects = Object.freeze([...objects]);
  if (typeof path !== 'string' || path.length === 0) refuse('bad_usage', 'a guard watches a file path');
  if (!Number.isInteger(intervalMs) || intervalMs < 0) refuse('bad_usage', 'a guard interval is a non-negative whole number of milliseconds');
  if (typeof clock !== 'function') refuse('bad_usage', 'a guard clock is a function');
  let checkedAt = 0;
  let stamp = null;

  return function revalidate() {
    let now;
    try {
      now = clock();
    } catch (error) {
      refuse('bad_usage', `a guard clock could not be read: ${errorText(error)}`);
    }
    if (typeof now !== 'number' || !Number.isFinite(now)) {
      refuse('bad_usage', `a guard clock returns a finite number, got ${show(now)}`);
    }
    if (now - checkedAt < intervalMs) return;
    checkedAt = now;

    let next;
    try {
      const stat = statSync(path);
      // ctime is in the stamp because mtime and size are both settable: a
      // same-length edit with its mtime restored is otherwise invisible, and
      // that is the shape a quiet revocation takes.
      next = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}:${stat.ino}`;
    } catch {
      refuse('traveler_missing', path);
    }
    // The file is only parsed when it changed, so the cost of a guard is a
    // stat per event and a read per edit.
    if (next === stamp) return;

    const document = loadTravelerDocument(path);
    if (document.id !== travelerId || document.layer !== travelerLayer) {
      refuse('revoked', `${path}: the document now names ${document.id} in ${document.layer}`);
    }

    const reloaded = initTraveler(document).traveler;
    for (const permission of permissions) {
      if (!reloaded.permissions.includes(permission)) {
        refuse('not_granted', `${travelerId} no longer holds ${permission}`);
      }
    }
    for (const objectKey of objects) {
      if (!reloaded.objects.includes(objectKey)) {
        refuse('not_granted', `${traveler.id} no longer reaches ${objectKey}`);
      }
    }

    // Stamped last, and only on a read that agreed. Stamping before the read
    // meant one failed read - a partial write, a file mid-copy - disarmed the
    // guard for the life of the process: the next event found the stamp
    // unchanged and returned without looking, so the run went on with a grant
    // the document no longer carried. A guard that stops verifying is a guard
    // that fails open, which is the one direction this is not allowed to take.
    stamp = next;
  };
}
