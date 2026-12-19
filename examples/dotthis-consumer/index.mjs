import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { OP_CLASS } from '../../src/contract.mjs';
import { TIER } from '../../src/tiers.mjs';
import { refuse } from '../../src/refusals.mjs';

// A first consumer of `dhaupin/.this`: read a tree, emit the events a pipe
// would carry. Nothing here writes to the tree, and nothing here dials.

// `.this` states and pipestruct tiers are the same axis, so the mapping is
// the identity function. A state is a claim about who may read the record,
// and a tier is a claim about who may read the receipt.
const STATES = Object.freeze({
  public: TIER.PUBLIC,
  private: TIER.PRIVATE,
  local: TIER.LOCAL,
  staging: TIER.STAGING,
});

// Kinds that record an event rather than a value. Two receipts cannot become
// one receipt, so those are serial by meaning. Only a value kind may be
// merged, and the allowlist is explicit, because merging a mutation you
// cannot classify is a lie with a receipt attached.
const VALUE_KINDS = Object.freeze(new Set(['brain', 'origin', 'recipe']));

export function planFromThis(root) {
  const manifestPath = join(root, 'this.json');
  if (!existsSync(manifestPath)) refuse('bad_this_tree', `no this.json at ${root}`);

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (typeof manifest.spec !== 'string') refuse('bad_this_tree', 'the manifest has no spec');

  const declared = manifest.kinds ? new Set(Object.keys(manifest.kinds)) : null;
  const events = [];
  const refusals = [];

  for (const state of Object.keys(STATES)) {
    const stateDir = join(root, state);
    if (!existsSync(stateDir)) continue;
    for (const namespace of dirs(stateDir)) {
      const namespaceDir = join(stateDir, namespace);
      for (const kind of dirs(namespaceDir)) {
        const kindDir = join(namespaceDir, kind);
        for (const file of files(kindDir).filter((name) => name.endsWith('.json'))) {
          const record = readRecord(join(kindDir, file));
          const where = `${state}/${namespace}/${kind}/${file}`;

          // An undeclared kind is refused by the spec, so the pipe will not
          // carry it. A record the tree cannot explain is a folder.
          if (declared && !declared.has(record.kind)) {
            refusals.push({ code: 'pipestruct_undeclared_kind', detail: where });
            continue;
          }

          // `.this` rule 7: nothing blessed may reference staging. The pipe
          // refuses to carry such a record, because carrying it would move a
          // staging fact into a blessed tier with a receipt that says it is fine.
          if (STATES[state] !== TIER.STAGING && pointsAtStaging(record)) {
            refusals.push({ code: 'pipestruct_this_ref_staging', detail: where });
            continue;
          }

          events.push({
            id: record.id,
            key: `${namespace}/${kind}/${record.subject}`,
            class: classify(record.kind),
            seq: events.length,
            payload: {
              location: record.payload?.location ?? null,
              sha256: record.payload?.sha256 ?? null,
              state: STATES[state],
              producer: record.producer ?? null,
            },
          });
        }
      }
    }
  }

  return { manifest, events, refusals };
}

// An unknown kind is never merged. Merging a mutation you cannot classify is
// a lie with a receipt attached, so the default is the conservative one.
export function classify(kind) {
  return VALUE_KINDS.has(kind) ? OP_CLASS.SQUASHABLE : OP_CLASS.SERIAL;
}

export function stateToTier(state) {
  const tier = STATES[state];
  if (!tier) refuse('unknown_tier', state);
  return tier;
}

function pointsAtStaging(record) {
  const locations = [record.payload?.location, ...(record.refs ?? []).map((ref) => ref.location)];
  return locations.some((location) => typeof location === 'string' && location.startsWith('staging/'));
}

function readRecord(path) {
  const record = JSON.parse(readFileSync(path, 'utf8'));
  if (typeof record.id !== 'string') refuse('bad_this_tree', `${path} has no id`);
  if (typeof record.kind !== 'string') refuse('bad_this_tree', `${path} has no kind`);
  if (typeof record.subject !== 'string') refuse('bad_this_tree', `${path} has no subject`);
  return record;
}

function dirs(path) {
  return readdirSync(path).filter((name) => statSync(join(path, name)).isDirectory());
}

function files(path) {
  return readdirSync(path).filter((name) => statSync(join(path, name)).isFile());
}
