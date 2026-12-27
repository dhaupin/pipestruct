import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import { assertOptions, refuse, show } from './refusals.mjs';

// The five extension layers. Three are required, because a frame without a
// way in, a way out and a way to serve is not a frame. The layer a module
// lives in decides what it may do, so a community contribution cannot ask
// for more authority than its folder grants. This is the whole security
// model of the extension surface: the blast radius is the layer.
export const LAYER = Object.freeze({
  PACKS: 'packs',
  ADAPTERS: 'adapters',
  CONNECTORS: 'connectors',
  SRV: 'srv',
  SERVICES: 'services',
});

export const LAYERS = Object.freeze(Object.values(LAYER));

export const REQUIRED_LAYERS = Object.freeze([
  LAYER.ADAPTERS,
  LAYER.CONNECTORS,
  LAYER.SRV,
]);

export const CAPABILITIES = Object.freeze({
  [LAYER.PACKS]: Object.freeze({ dials: false, holdsState: false, schedules: false }),
  [LAYER.ADAPTERS]: Object.freeze({ dials: false, holdsState: false, schedules: false }),
  [LAYER.CONNECTORS]: Object.freeze({ dials: true, holdsState: false, schedules: false }),
  [LAYER.SRV]: Object.freeze({ dials: true, holdsState: true, schedules: true }),
  [LAYER.SERVICES]: Object.freeze({ dials: false, holdsState: true, schedules: true }),
});

// No layer may spawn a process, start a VM, or reach the inspector. A spawn
// is a privilege break, and a frame that lets a pack make one has no layers
// left. An exception is a named rendering, not an import.
const NEVER = Object.freeze(['child_process', 'vm', 'inspector', 'worker_threads']);

// A layer that does not dial may not import a way to dial, and a layer that
// does not hold state may not reach the filesystem. These are import rules,
// not review notes: the source is scanned before the module is loaded, so
// community code is never executed to find out what it wanted.
const BY_LAYER = Object.freeze({
  [LAYER.PACKS]: [...NEVER, 'fs', 'fs/promises', 'net', 'http', 'https', 'tls', 'dgram', 'timers', 'timers/promises'],
  [LAYER.ADAPTERS]: [...NEVER, 'fs', 'fs/promises', 'net', 'http', 'https', 'tls', 'dgram', 'timers', 'timers/promises'],
  [LAYER.CONNECTORS]: [...NEVER, 'fs', 'fs/promises', 'timers', 'timers/promises'],
  [LAYER.SRV]: [...NEVER],
  [LAYER.SERVICES]: [...NEVER, 'net', 'http', 'https', 'tls', 'dgram'],
});

export function isLayer(value) {
  return LAYERS.includes(value);
}

export function assertLayer(value) {
  if (!isLayer(value)) refuse('unknown_layer', show(value));
  return value;
}

export function capabilities(layer) {
  assertLayer(layer);
  return CAPABILITIES[layer];
}

const normalize = (specifier) => specifier.replace(/^node:/, '');

// Every module specifier the source names, however it names it. A regex is
// enough here because a false negative is not silent: the runtime import
// still fails, and the gate runs on every contribution.
export function specifiersIn(source) {
  if (typeof source !== 'string') refuse('bad_usage', 'a layer scan reads source text');
  const found = new Set();
  const patterns = [
    /(?:^|[^.\w])import\s+(?:[^'"]*?\sfrom\s*)?['"]([^'"]+)['"]/g,
    /(?:^|[^.\w])import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /(?:^|[^.\w])require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    // A re-export is an import with another name: `export { x } from 'node:fs'`
    // reached the host while the scan reported no import at all.
    /(?:^|[^.\w])export\s+(?:[^'"]*?\sfrom\s*)?['"]([^'"]+)['"]/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) found.add(normalize(match[1]));
  }
  return [...found].sort();
}

export function forbiddenIn(options = {}) {
  const { layer, source } = assertOptions(options, 'forbiddenIn');
  const banned = new Set(BY_LAYER[assertLayer(layer)]);
  return specifiersIn(source).filter((specifier) => banned.has(normalize(specifier)));
}

export function assertLayerClean(options = {}) {
  const { id, layer, source } = assertOptions(options, 'assertLayerClean');
  const bad = forbiddenIn({ layer, source });
  if (bad.length) {
    refuse('layer_capability', `${id} in ${layer} may not import ${bad.join(', ')}`);
  }
  return true;
}

// A service runs inside the frame and is kept alive, so it must be able to
// stop. A service with a timer and no stop is a leak that outlives the pipe
// that started it, which is the exact failure this layer exists to prevent.
export function assertService(options = {}) {
  const { id, service } = assertOptions(options, 'assertService');
  if (!service || typeof service !== 'object') refuse('service_unmanaged', `${id} is not a service`);
  if (typeof service.start !== 'function') refuse('service_unmanaged', `${id} has no start`);
  if (typeof service.stop !== 'function') refuse('service_unmanaged', `${id} has no stop`);
  if (typeof service.tier !== 'string' || service.tier.length === 0) {
    refuse('service_unmanaged', `${id} declares no tier`);
  }
  return service;
}

// Entries are directories with an entry point, but a layer may tier them
// (`packs/public/<id>`), so the walk descends until it finds an index.js or a
// pack manifest. A worker pack has no index.js, and descending past it left the
// pack out of the layer tree entirely. A directory with neither an entry nor
// children is a named finding.
function collect(dir, prefix = '', root = dir, escaped = []) {
  const found = [];
  const stray = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    let isDirectory = entry.isDirectory();
    const id = prefix ? `${prefix}/${entry.name}` : entry.name;
    const sub = join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      // A linked directory is a layer entry too. Skipping it left a linked
      // entry outside `root` unlinted while the runtime could still reach it,
      // and a link to a file or to nothing is a named stray rather than a
      // silent omission.
      let real;
      let info;
      try {
        real = realpathSync(sub);
        info = statSync(sub);
      } catch {
        stray.push(id);
        continue;
      }
      if (real !== root && !real.startsWith(`${root}${sep}`)) {
        escaped.push({ id, real });
        continue;
      }
      if (!info.isDirectory()) {
        stray.push(id);
        continue;
      }
      isDirectory = true;
    }
    if (!isDirectory) continue;
    if (existsSync(join(sub, 'index.js')) || existsSync(join(sub, 'pack.json'))) {
      found.push({ id, dir: sub });
      continue;
    }
    const deeper = collect(sub, id, root, escaped);
    if (deeper.stray.length > 0) stray.push(...deeper.stray);
    if (deeper.length === 0) stray.push(id);
    else found.push(...deeper);
  }
  return Object.assign(found, { stray, escaped });
}

// Read the tree without running it. Community code is inspected as text,
// never imported, so a hostile module cannot execute during the gate.
export function lintLayers(root) {
  if (typeof root !== 'string' || root.length === 0) refuse('bad_usage', 'a layer scan names its root');
  const layers = {};
  const findings = [];
  // The tree itself may be reached through a link (a checkout kept under a
  // stable name). Compare real paths to real paths, or every entry under a
  // linked root reads as an escape.
  let realRoot;
  try {
    realRoot = realpathSync(resolve(root));
  } catch (error) {
    refuse('bad_usage', `${root}: ${error.code ?? error.message ?? 'cannot be resolved'}`);
  }

  for (const layer of LAYERS) {
    const dir = join(root, layer);
    if (!existsSync(dir)) continue;
    const entries = collect(dir, '', realRoot, []);
    layers[layer] = entries.map((entry) => entry.id).sort();

    for (const id of entries.stray) {
      findings.push({ code: 'missing_entry', layer, id, detail: `${layer}/${id}/index.js` });
    }
    for (const { id, real } of entries.escaped) {
      findings.push({ code: 'layer_capability', layer, id, detail: `${layer}/${id} resolves outside the layer tree at ${real}` });
    }

    for (const entry of entries) {
      // A pack names its entry in the manifest. A worker pack's entry is a
      // host-native program, so there is no JavaScript surface to scan; the
      // process boundary is what constrains it. The pack still belongs in the
      // layer tree, and `lintPacks` checks the declaration that runs it.
      let sourcePath = join(entry.dir, 'index.js');
      if (layer === LAYER.PACKS && existsSync(join(entry.dir, 'pack.json'))) {
        let manifest;
        try {
          manifest = JSON.parse(readFileSync(join(entry.dir, 'pack.json'), 'utf8'));
        } catch {
          manifest = null;
        }
        if (!manifest || typeof manifest.entry !== 'string') continue;
        sourcePath = join(entry.dir, manifest.entry);
        if (!/\.(?:mjs|js|cjs)$/i.test(manifest.entry)) continue;
      }
      let source;
      try {
        source = readFileSync(sourcePath, 'utf8');
      } catch (error) {
        findings.push({
          code: 'layer_capability',
          layer,
          id: entry.id,
          detail: `${layer}/${entry.id}/index.js could not be read: ${error?.code ?? error?.message ?? 'unknown'}`,
        });
        continue;
      }
      const bad = forbiddenIn({ layer, source });
      if (bad.length) findings.push({ code: 'layer_capability', layer, id: entry.id, specifiers: bad });
    }
  }

  for (const layer of REQUIRED_LAYERS) {
    if (!layers[layer] || layers[layer].length === 0) findings.push({ code: 'missing_layer', layer });
  }

  return { layers, findings, ok: findings.length === 0 };
}

export function assertLayers(root) {
  const report = lintLayers(root);
  if (!report.ok) {
    const first = report.findings[0];
    const detail = first.specifiers
      ? `${first.layer}/${first.id} may not import ${first.specifiers.join(', ')}`
      : `${first.layer}: ${first.code}`;
    refuse(first.code, detail);
  }
  return report;
}

// The other half of the layer boundary, and the one that keeps the runtime
// portable: the core may not import any layer. A pack that reaches into the
// core is an extension using a level it was granted; a core that reaches into
// a pack is a runtime that cannot be released without the pack, which is how
// a frame stops being an engine.
export function lintCore(root) {
  if (typeof root !== 'string' || root.length === 0) refuse('bad_usage', 'a core scan names its root');
  const coreDir = join(root, 'src');
  if (!existsSync(coreDir)) refuse('bad_usage', `${root} has no src directory`);
  const findings = [];

  for (const file of readdirSync(coreDir).filter((name) => name.endsWith('.mjs'))) {
    let source;
    try {
      source = readFileSync(join(coreDir, file), 'utf8');
    } catch (error) {
      findings.push({ code: 'layer_capability', file: `src/${file}`, detail: `src/${file} could not be read: ${error?.code ?? error?.message ?? 'unknown'}` });
      continue;
    }
    for (const match of source.matchAll(/(?:from\s+|import\(\s*)['"]([^'"]+)['"]/g)) {
      const specifier = match[1];
      if (!specifier.startsWith('.')) continue;

      const resolved = relative(root, resolve(coreDir, specifier));
      const [head] = resolved.split(sep);
      if (LAYERS.includes(head)) {
        findings.push({ code: 'core_imports_layer', file: `src/${file}`, imports: resolved });
      }
    }
  }

  return { findings, ok: findings.length === 0 };
}
