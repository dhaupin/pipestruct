import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { refuse } from './refusals.mjs';
import { assertSurface } from './surface.mjs';

// Loading a pack is manifest first, entry second, and the entry must exist.
// A pack that cannot be loaded is a refusal, never an empty result.
export async function loadPack(dir) {
  const manifestPath = join(dir, 'pack.json');
  if (!existsSync(manifestPath)) refuse('bad_manifest', `${dir} has no pack.json`);

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const entryPath = join(dir, manifest.entry ?? 'index.js');
  if (!existsSync(entryPath)) refuse('missing_entry', `${manifest.name}: ${manifest.entry}`);

  // The surface is checked before the module is imported, because importing it
  // is what runs it. A pack that reaches for the host or for the frame's
  // authority is refused while it is still text.
  assertSurface(entryPath, { name: manifest.name });

  const module = await import(pathToFileURL(entryPath).href);
  const pack = module.default;
  if (!pack || typeof pack.decide !== 'function') {
    refuse('bad_manifest', `${manifest.name}: entry has no decide()`);
  }
  // The manifest names the pipe and the registry grants that name, so a module
  // that answers to a different one is not the pack that was allowed. The
  // sandboxed runner holds the same rule (src/worker.mjs); this is the
  // in-process half, and a port owes both.
  if (pack.id !== manifest.name) {
    refuse('bad_pack', `${manifest.name}: entry calls itself ${pack.id ?? 'nothing'}`);
  }

  // A manifest may declare hooks by export name, so a pack's hooks are visible
  // in the manifest and wired from the module rather than hidden in code. A
  // declared hook that the module does not export is a refusal, not a silence.
  const bound = {};
  for (const [point, exportName] of Object.entries(manifest.hooks ?? {})) {
    if (typeof module[exportName] !== 'function') {
      refuse('hook_capability', `${manifest.name}.${point}: ${exportName} is not exported`);
    }
    bound[point] = module[exportName];
  }

  return {
    ...pack,
    id: pack.id ?? manifest.name,
    manifest,
    hooks: { ...(pack.hooks ?? {}), ...bound },
  };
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
