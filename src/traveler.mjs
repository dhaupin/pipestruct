import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';

import { createFabric } from './fabric.mjs';
import { refuse } from './refusals.mjs';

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

export function travelerDocument(traveler, { registry, revoked = false } = {}) {
  if (!traveler || typeof traveler.id !== 'string') refuse('unknown_traveler', 'a document needs a traveler');
  if (!registry || typeof registry !== 'object') {
    refuse('schema_violation', 'a traveler document carries the registry it is read against');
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
  // Write then rename, so a crash mid-write leaves the previous document rather
  // than a truncated one that would read as corrupt on the next start.
  const temp = `${path}.tmp`;
  writeFileSync(temp, `${JSON.stringify(document, null, 2)}\n`);
  renameSync(temp, path);
  return path;
}

export function loadTravelerDocument(path) {
  if (!existsSync(path)) refuse('traveler_missing', path);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    refuse('traveler_corrupt', `${path}: not JSON`);
  }
  if (parsed?.traveler !== TRAVELER_SCHEMA) {
    refuse('traveler_corrupt', `${path}: expected ${TRAVELER_SCHEMA}, got ${parsed?.traveler ?? 'nothing'}`);
  }
  // A revoked traveler is refused at load, not after it has decided something.
  // Revocation that arrives late is revocation that arrived after the spend.
  if (parsed.revoked === true) refuse('revoked', `${path}: ${parsed.id}`);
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
  const fabric = createFabric().load({ document: document.registry });
  // A document that omits its groups holds none; a document that writes
  // `"groups": null` is malformed, and the fabric refuses it by name rather
  // than reading a broken field as an empty one.
  const traveler = fabric.init({
    id: document.id,
    layer: document.layer,
    groups: document.groups === undefined ? [] : document.groups,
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
export function watchTraveler({ traveler, path, intervalMs = 1000, clock = () => Date.now() } = {}) {
  let checkedAt = 0;
  let stamp = null;

  return function revalidate() {
    const now = clock();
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
    if (document.id !== traveler.id || document.layer !== traveler.layer) {
      refuse('revoked', `${path}: the document now names ${document.id} in ${document.layer}`);
    }

    const reloaded = initTraveler(document).traveler;
    for (const permission of traveler.permissions) {
      if (!reloaded.permissions.includes(permission)) {
        refuse('not_granted', `${traveler.id} no longer holds ${permission}`);
      }
    }
    for (const objectKey of traveler.objects) {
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
