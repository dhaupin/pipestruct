import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { refuse } from './refusals.mjs';

// Loading a pack is manifest first, entry second, and the entry must exist.
// A pack that cannot be loaded is a refusal, never an empty result.
export async function loadPack(dir) {
  const manifestPath = join(dir, 'pack.json');
  if (!existsSync(manifestPath)) refuse('bad_manifest', `${dir} has no pack.json`);

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const entryPath = join(dir, manifest.entry ?? 'index.js');
  if (!existsSync(entryPath)) refuse('missing_entry', `${manifest.name}: ${manifest.entry}`);

  const module = await import(pathToFileURL(entryPath).href);
  const pack = module.default;
  if (!pack || typeof pack.decide !== 'function') {
    refuse('bad_manifest', `${manifest.name}: entry has no decide()`);
  }

  return { ...pack, id: pack.id ?? manifest.name, manifest };
}

export async function loadPacks(root, names = null) {
  const { readdirSync } = await import('node:fs');
  const dirs = names ?? readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const packs = new Map();
  for (const name of dirs) {
    const pack = await loadPack(join(root, name));
    if (packs.has(pack.id)) refuse('duplicate_pack_id', pack.id);
    packs.set(pack.id, pack);
  }
  return packs;
}
