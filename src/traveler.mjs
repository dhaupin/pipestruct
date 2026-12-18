import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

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
  const traveler = fabric.init({ id: document.id, layer: document.layer, groups: document.groups ?? [] });
  return { fabric, traveler };
}

export function loadTraveler(path) {
  return initTraveler(loadTravelerDocument(path));
}
