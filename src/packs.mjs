import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { copyFrozen } from './copy.mjs';
import { errorText, pathExists, readJsonFile, refuse, show } from './refusals.mjs';
import { isHook } from './hooks.mjs';
import { assertModuleEntry, assertSurface, confineEntry } from './surface.mjs';

// Loading a pack is manifest first, entry second, and the entry must exist.
// A pack that cannot be loaded is a refusal, never an empty result.
export async function loadPack(dir) {
  if (typeof dir !== 'string' || dir.length === 0) refuse('bad_manifest', 'a pack is loaded from a directory');
  const manifestPath = join(dir, 'pack.json');
  if (!pathExists(manifestPath)) refuse('bad_manifest', `${dir} has no pack.json`);

  const manifest = readJsonFile(manifestPath, 'bad_manifest', { noFollow: true }).value;
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    refuse('bad_manifest', `${dir}/pack.json is not a manifest object`);
  }
  if (typeof manifest.name !== 'string' || manifest.name.length === 0) {
    refuse('bad_manifest', `${dir}/pack.json needs a name`);
  }
  const declaredHooks = manifest.hooks === undefined ? {} : manifest.hooks;
  if (!declaredHooks || typeof declaredHooks !== 'object' || Array.isArray(declaredHooks)) {
    refuse('hook_capability', `${manifest.name}: hooks must be an object`);
  }
  for (const [point, exportName] of Object.entries(declaredHooks)) {
    if (!isHook(point)) refuse('unknown_hook', `${manifest.name}: ${point}`);
    if (typeof exportName !== 'string' || exportName.length === 0) {
      refuse('hook_capability', `${manifest.name}.${point}: a hook names an export`);
    }
  }
  const entryPath = confineEntry(dir, manifest.entry);
  if (!existsSync(entryPath)) refuse('missing_entry', `${manifest.name}: ${manifest.entry}`);
  assertModuleEntry(entryPath);

  // The surface is checked before the module is imported, because importing it
  // is what runs it. A pack that reaches for the host or for the frame's
  // authority is refused while it is still text.
  assertSurface(entryPath, { name: manifest.name });

  let module;
  try {
    module = await import(pathToFileURL(entryPath).href);
  } catch (error) {
    // A syntax error, a top-level throw or a missing dependency is the pack's
    // file, not the engine's bug. The loader promised a refusal by name.
    refuse('bad_pack', `${manifest.name}: entry could not be imported: ${errorText(error)}`);
  }
  let pack;
  try {
    pack = module.default;
  } catch (error) {
    refuse('bad_pack', `${manifest.name}: entry default could not be read: ${errorText(error)}`);
  }
  // The entry is extension code, so its own fields are read once, behind a
  // guard. A getter that throws used to escape as an engine error, and a
  // spread at the end read every field again. The copy is the pack the loader
  // checks and returns; a field that cannot be read is a refusal by name.
  let entry;
  try {
    entry = pack && typeof pack === 'object' && !Array.isArray(pack) ? { ...pack } : pack;
  } catch (error) {
    refuse('bad_pack', `${manifest.name}: entry could not be read: ${errorText(error)}`);
  }
  if (!entry || typeof entry.decide !== 'function') {
    refuse('bad_manifest', `${manifest.name}: entry has no decide()`);
  }
  // The manifest names the pipe and the registry grants that name, so a module
  // that answers to a different one is not the pack that was allowed. The
  // sandboxed runner holds the same rule (src/worker.mjs); this is the
  // in-process half, and a port owes both.
  if (!Object.hasOwn(entry, 'id') || entry.id !== manifest.name) {
    const called = typeof entry.id === 'string' ? entry.id : show(entry.id ?? 'nothing');
    refuse('bad_pack', `${manifest.name}: entry calls itself ${called}`);
  }

  // A manifest may declare hooks by export name, so a pack's hooks are visible
  // in the manifest and wired from the module rather than hidden in code. A
  // declared hook that the module does not export is a refusal, not a silence.
  const moduleHooks = Object.hasOwn(entry, 'hooks') ? entry.hooks : {};
  if (!moduleHooks || typeof moduleHooks !== 'object' || Array.isArray(moduleHooks)) {
    refuse('hook_capability', `${manifest.name}: hooks must be an object`);
  }
  let hookEntries;
  try {
    hookEntries = Object.entries(moduleHooks);
  } catch (error) {
    refuse('hook_capability', `${manifest.name}: hooks could not be read: ${errorText(error)}`);
  }
  const hooks = {};
  for (const [point, fn] of hookEntries) {
    if (!isHook(point)) refuse('unknown_hook', `${manifest.name}: ${point}`);
    if (typeof fn !== 'function') refuse('hook_capability', `${manifest.name}.${point} is not a function`);
    // The validated read is the copy that returns. Spreading `entry.hooks`
    // again at the end read a stateful getter a second time, so a table that
    // answered once could throw or change after the gate had passed it.
    hooks[point] = fn;
  }

  const bound = {};
  for (const [point, exportName] of Object.entries(declaredHooks)) {
    let exported;
    try {
      exported = Object.hasOwn(module, exportName) ? module[exportName] : undefined;
    } catch (error) {
      refuse('hook_capability', `${manifest.name}.${point}: ${exportName} could not be read: ${errorText(error)}`);
    }
    if (typeof exported !== 'function') {
      refuse('hook_capability', `${manifest.name}.${point}: ${exportName} is not exported`);
    }
    bound[point] = exported;
  }

  // A loaded pack is a handle the frame hands around, so its fields are not
  // writable after the loader validated them. The entry's own fields are
  // already copied; the wrapper owns the rest.
  return Object.freeze({
    ...entry,
    id: entry.id ?? manifest.name,
    manifest: copyFrozen(manifest),
    hooks: Object.freeze({ ...hooks, ...bound }),
  });
}

// A caller may name the packs it wants, and a name is one directory in the
// root. A name that carries a separator, a parent step or a NUL is a path, not a
// pack, so it is refused before the join can leave the directory the caller
// handed us.
const assertPackNames = (names) => {
  if (!Array.isArray(names)) refuse('bad_usage', 'loadPacks names a list of pack directory names');
  for (const name of names) {
    if (
      typeof name !== 'string'
      || name.length === 0
      || name === '.'
      || name === '..'
      || name.includes('/')
      || name.includes('\\')
      || name.includes('\0')
    ) {
      refuse('bad_usage', `${show(name)} is not a pack directory name`);
    }
  }
  return names;
};

export async function loadPacks(root, names = null) {
  if (typeof root !== 'string' || root.length === 0) refuse('bad_manifest', 'packs are loaded from a directory');
  const requested = names === null ? null : assertPackNames(names);
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch (error) {
    refuse('bad_manifest', `${root}: ${error?.code === 'ENOENT' ? 'no such packs directory' : errorText(error)}`);
  }
  const dirs = requested ?? entries
    // A pack is a directory, and a link to one is a directory too: a linked
    // pack that fell out of the walk would be an empty result where the caller
    // asked for a set, and the one thing this loader does not do is go quiet. A
    // link that resolves to nothing, or to a file, is refused by name.
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => {
      if (entry.isSymbolicLink()) {
        let target;
        try {
          target = statSync(join(root, entry.name));
        } catch {
          refuse('bad_manifest', `${entry.name} is a link to nothing`);
        }
        if (!target.isDirectory()) refuse('bad_manifest', `${entry.name} is a link to a file, not a pack`);
      }
      return entry.name;
    })
    .sort();
  const packs = new Map();
  for (const name of dirs) {
    const pack = await loadPack(join(root, name));
    if (packs.has(pack.id)) refuse('duplicate_pack_id', pack.id);
    packs.set(pack.id, pack);
  }
  return packs;
}
