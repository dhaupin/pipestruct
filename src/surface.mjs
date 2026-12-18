import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';
import { refuse } from './refusals.mjs';

// A pack decides. It does not act, dial, read the host, or carry its own
// dependencies, so the only modules it may reach are the two that let it say
// what it decided: the verdict and action vocabulary, and the refusal
// vocabulary. Everything else in src/ is the frame's authority, and a pack
// that imports it has reached past the gate that granted it a run. The tier
// check, the arming key, the budget and the trace all live on the other side
// of that import, so an import is not a style problem: it is the whole gate
// being optional.
//
// This is a static scan, so it reads what the file says rather than what it
// computes. A pack that assembles a specifier at runtime is refused outright
// for exactly that reason, and a pack you do not trust belongs out of process
// behind the worker wire, where the boundary is a process rather than a rule.
export const PACK_MAY_IMPORT = Object.freeze(['contract.mjs', 'refusals.mjs']);

// The same two modules by the names a published pack uses. The package's root
// entry is the frame (renderings, fabric, trace, worker, ledger), so importing
// it is the one import that makes every gate optional. It is refused with the
// two subpaths named, because a pack author who reached for it wanted the
// vocabulary and can have it.
export const PACK_MAY_REQUIRE = Object.freeze(['pipestruct/contract', 'pipestruct/refusals']);

// The host's globals are the host's. `fetch` matters most: a pack that calls it
// has dialled without a rendering, so no tier, no arming key, no budget and no
// receipt applied. The rest either reach the process or reach around a module.
const HOST_GLOBALS = Object.freeze([
  [/\bprocess\s*\./, 'process', 'the host process is not the pack\'s to touch'],
  [/\bglobalThis\b/, 'globalThis', 'a pack may not reach the global object'],
  [/\beval\s*\(/, 'eval', 'code built at runtime cannot be audited'],
  [/\bnew\s+Function\s*\(/, 'new Function', 'code built at runtime cannot be audited'],
  [/\bfetch\s*\(/, 'fetch', 'a dial goes through a rendering, never around one'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest', 'a dial goes through a rendering, never around one'],
  [/\bWebSocket\b/, 'WebSocket', 'a dial goes through a rendering, never around one'],
  [/\bcreateRequire\b/, 'createRequire', 'a pack may not build a require of its own'],
]);

const IMPORT_RE = /(?:^|[\s;{}()])(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"\n]+)['"]/g;
const REQUIRE_RE = /\brequire\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g;
const DYNAMIC_RE = /\bimport\s*\(/g;

// Comments out, strings blanked, and both in one pass so a `//` inside a string
// is not a comment and a `fetch` inside a string is not a call. `noComments`
// keeps string bodies because the specifier is the thing being read.
function mask(source) {
  const noComments = source.split('');
  const noStrings = source.split('');
  const blank = (target, from, to) => {
    for (let index = from; index < to && index < target.length; index += 1) {
      if (target[index] !== '\n') target[index] = ' ';
    }
  };
  let state = 'code';
  let quote = null;
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (state === 'code') {
      if (char === '/' && next === '/') {
        state = 'line';
        start = index;
        index += 1;
      } else if (char === '/' && next === '*') {
        state = 'block';
        start = index;
        index += 1;
      } else if (char === "'" || char === '"') {
        state = 'string';
        quote = char;
        start = index + 1;
      } else if (char === '`') {
        state = 'template';
        start = index + 1;
      }
      continue;
    }
    if (state === 'line') {
      if (char === '\n') {
        blank(noComments, start, index);
        blank(noStrings, start, index);
        state = 'code';
      }
      continue;
    }
    if (state === 'block') {
      if (char === '*' && next === '/') {
        blank(noComments, start, index + 2);
        blank(noStrings, start, index + 2);
        state = 'code';
        index += 1;
      }
      continue;
    }
    if (state === 'string') {
      if (char === '\\') {
        index += 1;
      } else if (char === quote) {
        blank(noStrings, start, index);
        state = 'code';
      }
      continue;
    }
    if (state === 'template') {
      if (char === '\\') {
        index += 1;
      } else if (char === '`') {
        blank(noComments, start, index);
        blank(noStrings, start, index);
        state = 'code';
      }
    }
  }
  if (state === 'line') {
    blank(noComments, start, source.length);
    blank(noStrings, start, source.length);
  }
  return { noComments: noComments.join(''), noStrings: noStrings.join('') };
}

function classify(spec, file, packDir) {
  if (spec.startsWith('node:')) {
    return { code: 'layer_capability', detail: `a pack may not reach the host builtin ${spec}` };
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(spec)) {
    return { code: 'layer_capability', detail: `a pack may not import the URL ${spec}` };
  }
  if (spec.startsWith('.') || spec.startsWith('/')) {
    const target = resolve(dirname(file), spec);
    const insidePack = target === packDir || target.startsWith(`${packDir}/`);
    if (insidePack) {
      if (!existsSync(target)) {
        return { code: 'bad_pack', detail: `imports ${spec}, which is not on disk` };
      }
      return { follow: target };
    }
    if (PACK_MAY_IMPORT.includes(basename(target))) return {};
    return {
      code: 'layer_capability',
      detail: `imports ${relative(process.cwd(), target)}, which is not the decision vocabulary`,
    };
  }
  if (PACK_MAY_REQUIRE.includes(spec)) return {};
  if (spec === 'pipestruct') {
    return {
      code: 'layer_capability',
      detail: 'imports the frame; a pack may import pipestruct/contract and pipestruct/refusals',
    };
  }
  return { code: 'layer_capability', detail: `carries the dependency ${spec}, which the frame cannot audit` };
}

export function scanSurface(entryPath, { limit = 200 } = {}) {
  const start = resolve(entryPath);
  const packDir = dirname(start);
  const findings = [];
  const files = [];
  const seen = new Set();
  const recorded = new Set();
  const queue = [start];

  const record = (file, detail, code = 'layer_capability') => {
    const key = `${file}\u0000${detail}`;
    if (recorded.has(key)) return;
    recorded.add(key);
    findings.push({ file: relative(process.cwd(), file), code, detail });
  };

  while (queue.length > 0 && files.length < limit) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    let source;
    try {
      source = readFileSync(file, 'utf8');
    } catch {
      record(file, 'the module could not be read');
      continue;
    }
    files.push(relative(process.cwd(), file));
    const { noComments, noStrings } = mask(source);

    for (const pattern of [IMPORT_RE, REQUIRE_RE]) {
      for (const match of noComments.matchAll(pattern)) {
        const verdict = classify(match[1], file, packDir);
        if (verdict.follow) queue.push(verdict.follow);
        else if (verdict.code) record(file, verdict.detail, verdict.code);
      }
    }

    for (const match of noComments.matchAll(DYNAMIC_RE)) {
      const after = noComments.slice(match.index + match[0].length).replace(/^\s+/, '');
      if (after[0] !== "'" && after[0] !== '"') {
        record(file, 'a computed import cannot be audited, so the pack is not loaded');
      }
    }

    for (const [pattern, name, why] of HOST_GLOBALS) {
      if (pattern.test(noStrings)) record(file, `${name}: ${why}`);
    }
  }

  return { ok: findings.length === 0, findings, files };
}

export function assertSurface(entryPath, { name = null } = {}) {
  const report = scanSurface(entryPath);
  if (report.ok) return report;
  const [first] = report.findings;
  const rest = report.findings.length > 1 ? ` (and ${report.findings.length - 1} more)` : '';
  refuse(first.code, `${name ?? basename(dirname(entryPath))}: ${first.detail}${rest}`);
  return report;
}
