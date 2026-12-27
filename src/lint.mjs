import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { errorText, readJsonFile } from './refusals.mjs';
import { scanSurface, moduleEntryProblem } from './surface.mjs';
import { readWorkerSpec } from './worker.mjs';

const SEMVER = /^\d+\.\d+\.\d+/;
const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

// The SPEC v1 manifest shape, checked natively so the gate works with zero
// dependencies and no network. It is a subset of packstruct's lint, and it
// is deliberately the subset this host relies on.
export function lintPacks(root) {
  const verdicts = [];
  const refusals = [];
  const seen = new Map();
  const broken = [];
  const dirs = findPackDirs(root, [], 0, broken);

  if (dirs.length === 0) {
    refusals.push({ code: 'pipestruct_bad_manifest', detail: `no packs tree at ${root}` });
    for (const detail of broken) refusals.push({ code: 'pipestruct_bad_manifest', detail });
    return { ok: false, verdicts, refusals };
  }
  for (const detail of broken) refusals.push({ code: 'pipestruct_bad_manifest', detail });

  for (const dir of dirs.sort()) {
    const name = basename(dir);
    const manifestPath = join(dir, 'pack.json');

    let manifest;
    try {
      manifest = readJsonFile(manifestPath, 'bad_manifest', { noFollow: true }).value;
    } catch (error) {
      refusals.push({ code: 'pipestruct_bad_manifest', detail: `${name}: ${errorText(error)}` });
      continue;
    }
    // A manifest that parses to null, a string or a list is not a manifest, and
    // reading `.schemaVersion` off it is a TypeError in the gate that exists to
    // report problems rather than throw them.
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
      refusals.push({ code: 'pipestruct_bad_manifest', detail: `${name}: pack.json is not an object` });
      continue;
    }

    const problems = [];
    if (manifest.schemaVersion !== 1) problems.push('schemaVersion must be 1');
    const named = typeof manifest.name === 'string' && KEBAB.test(manifest.name);
    if (!named) {
      problems.push('name must be kebab-case');
    } else if (manifest.name !== name) {
      problems.push(`name ${manifest.name} does not match the directory`);
    }
    if (typeof manifest.description !== 'string' || manifest.description.length < 20) {
      problems.push('description must be a sentence');
    }
    if (typeof manifest.version !== 'string' || !SEMVER.test(manifest.version)) {
      problems.push('version must be semver');
    }
    // The pack's directory is the unit of trust, and lint is where an author
    // reads that first: an entry that climbs out of it is refused here rather
    // than at the load that would have run it.
    if (typeof manifest.entry !== 'string') {
      problems.push('entry must name an existing file');
    } else if (!resolve(dir, manifest.entry).startsWith(`${resolve(dir)}${sep}`)) {
      problems.push('entry must stay inside the pack directory');
    } else if (!existsSync(join(dir, manifest.entry))) {
      problems.push('entry must name an existing file');
    } else {
      // The loader resolves the real path, because a symlink inside the pack
      // that points outside is the same escape with a file's blessing. The lint
      // has to read the same rule or a clean report names a pack the loader
      // refuses.
      try {
        const base = realpathSync(resolve(dir));
        const target = realpathSync(join(dir, manifest.entry));
        if (!target.startsWith(`${base}${sep}`)) {
          problems.push('entry must stay inside the pack directory');
        } else if (!statSync(target).isFile()) {
          // The runner opens the entry as a file. A directory or a FIFO that
          // sits inside the pack passes the existence and confinement checks
          // and then fails at the door, so the lint reads the same shape.
          problems.push('entry must name a regular file');
        }
      } catch {
        problems.push('entry must name an existing file');
      }
    }
    if (manifest.hooks !== undefined) {
      const points = ['beforeDecide', 'afterDecide', 'afterForward', 'onRefusal'];
      if (manifest.hooks === null || typeof manifest.hooks !== 'object' || Array.isArray(manifest.hooks)) {
        problems.push('hooks must be an object of point to export name');
      } else {
        for (const [point, exportName] of Object.entries(manifest.hooks)) {
          if (!points.includes(point)) problems.push(`hooks.${point} is not a frame point`);
          else if (typeof exportName !== 'string' || exportName.length === 0) {
            problems.push(`hooks.${point} must name an export`);
          }
        }
      }
    }
    if (named) {
      if (seen.has(manifest.name)) {
        problems.push(`duplicate id, also at ${seen.get(manifest.name)}`);
      } else {
        seen.set(manifest.name, name);
      }
    }

    // A worker pack decides elsewhere (`spec/worker.md`). Its entry is the
    // program the host runs, not an ES module, so the module gate and the
    // surface scan do not apply. The declaration beside the manifest is the
    // part this engine can check, and it is checked by the same reader the
    // runner uses, so a clean report names a pack the runner would accept.
    const foreign = existsSync(join(dir, 'worker.json'));
    if (foreign) {
      try {
        readWorkerSpec(dir);
      } catch (error) {
        problems.push(`worker.json is not usable: ${errorText(error)}`);
      }
    }

    if (problems.length) {
      refusals.push({ code: 'pipestruct_bad_manifest', detail: `${name}: ${problems.join('; ')}` });
    } else if (foreign) {
      verdicts.push({ pack: manifest.name, verdict: 'HELD' });
    } else {
      // A manifest can be perfect and the module can still reach for the host,
      // or fail to load as a module at all. The lint reads the same entry rule
      // as the loader, because a clean report for a pack that cannot run is the
      // drift this gate exists to prevent.
      const moduleProblem = moduleEntryProblem(join(dir, manifest.entry));
      if (moduleProblem) {
        refusals.push({ code: 'pipestruct_bad_manifest', detail: `${name}: ${moduleProblem}` });
      } else {
        // The surface is part of the manifest's promise, so lint reads it here
        // rather than waiting for the first run to import something it should not.
        const surface = scanSurface(join(dir, manifest.entry));
        for (const finding of surface.findings) {
          refusals.push({ code: `pipestruct_${finding.code}`, detail: `${name}: ${finding.detail}` });
        }
        if (surface.ok) verdicts.push({ pack: manifest.name, verdict: 'HELD' });
      }
    }
  }

  return { ok: refusals.length === 0, verdicts, refusals };
}

// A packs tree groups packs by disclosure tier, so the walk descends until it
// finds a directory that holds a manifest. That directory is the pack.
function findPackDirs(root, found = [], depth = 0, broken = []) {
  if (depth > 4) return found;
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return found;
  }
  // Any entry named pack.json makes this directory a pack, whatever the entry
  // is. The manifest read refuses a link, a directory, a device and a FIFO, and
  // testing only `isFile()` let the walk pass over each of them while the
  // loader refused the same directory by name.
  if (entries.some((entry) => entry.name === 'pack.json')) {
    found.push(root);
    return found;
  }
  for (const entry of entries) {
    // A linked pack is a pack: skipping the link would leave it unlinted while
    // the loader refused it, which is the drift this walk exists to avoid. A
    // link that resolves to a file or to nothing is the same drift in the
    // other direction: the loader refused it and the lint said the tree was
    // clean.
    if (entry.isSymbolicLink()) {
      let target;
      try {
        target = statSync(join(root, entry.name));
      } catch {
        broken.push(`${join(root, entry.name)} is a link to nothing`);
        continue;
      }
      if (!target.isDirectory()) {
        broken.push(`${join(root, entry.name)} is a link to a file, not a pack`);
        continue;
      }
    }
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      findPackDirs(join(root, entry.name), found, depth + 1, broken);
    }
  }
  return found;
}
