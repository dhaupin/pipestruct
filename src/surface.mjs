import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertOptions, readJsonFile, readTextFile, refuse, errorText } from './refusals.mjs';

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
// The vocabulary is two files, and they are these two files. The list used to be
// two basenames, which meant any file called `contract.mjs` anywhere on disk was
// "the decision vocabulary" and was not read: a pack shipped beside another pack
// could import its neighbour's module, the one that decides, and the scan
// reported a clean tree. A path is the thing that names a module.
const VOCABULARY = Object.freeze(new Set([
  realpathSync(fileURLToPath(new URL('./contract.mjs', import.meta.url))),
  realpathSync(fileURLToPath(new URL('./refusals.mjs', import.meta.url))),
]));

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
  [/\bprocess\b/, 'process', 'the host process is not the pack\'s to touch'],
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
//
// A regular expression is neither a comment nor a string: `/['"]/` is one token
// whose body may hold a quote, and reading that quote as the start of a string
// blanked the rest of the file, so one line at the top of a pack hid every
// `fetch(` after it. A template's `${}` is code again inside the literal for the
// same reason. `/` starts a regex only where a value may start, so the last
// significant character decides: after an identifier, a `)` or a `]` it is a
// division.
const REGEX_AFTER = new Set('(,=:[!&|?{};+-*%<>~^'.split(''));
const REGEX_AFTER_WORD = /(?:^|[^\w$])(?:return|typeof|instanceof|in|of|new|delete|void|case|do|else|yield|await|throw)$/;

function mayStartRegex(tail) {
  const trimmed = tail.replace(/\s+$/, '');
  if (trimmed.length === 0) return true;
  return REGEX_AFTER.has(trimmed[trimmed.length - 1]) || REGEX_AFTER_WORD.test(trimmed);
}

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
  let tail = '';
  let inClass = false;
  // One entry per open `${`, holding that expression's brace depth, so a
  // template inside a template returns to the right place.
  const expressions = [];

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];

    if (state === 'code') {
      if (char === '/' && next === '/') {
        state = 'line';
        start = index;
        index += 1;
        continue;
      }
      if (char === '/' && next === '*') {
        state = 'block';
        start = index;
        index += 1;
        continue;
      }
      if (char === '/' && mayStartRegex(tail)) {
        state = 'regex';
        inClass = false;
        start = index;
        continue;
      }
      if (char === "'" || char === '"') {
        state = 'string';
        quote = char;
        start = index + 1;
        continue;
      }
      if (char === '`') {
        state = 'template';
        start = index + 1;
        continue;
      }
      if (expressions.length > 0) {
        if (char === '{') {
          expressions[expressions.length - 1] += 1;
        } else if (char === '}') {
          if (expressions[expressions.length - 1] === 0) {
            expressions.pop();
            state = 'template';
            start = index + 1;
            tail = '`';
            continue;
          }
          expressions[expressions.length - 1] -= 1;
        }
      }
      tail = (tail + char).slice(-24);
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
        tail = 'x';
      }
      continue;
    }

    if (state === 'regex') {
      if (char === '\\') {
        index += 1;
      } else if (char === '\n') {
        // Not a regex after all: nothing was blanked, so the line is read as
        // code and a real string on it is still read as a string.
        state = 'code';
      } else if (char === '[') {
        inClass = true;
      } else if (char === ']') {
        inClass = false;
      } else if (char === '/' && !inClass) {
        blank(noComments, start, index);
        blank(noStrings, start, index);
        state = 'code';
        tail = '/';
      }
      continue;
    }

    // state === 'template'
    if (char === '\\') {
      index += 1;
    } else if (char === '`') {
      blank(noComments, start, index);
      blank(noStrings, start, index);
      state = 'code';
      tail = '`';
    } else if (char === '$' && next === '{') {
      blank(noComments, start, index);
      blank(noStrings, start, index);
      expressions.push(0);
      state = 'code';
      tail = '(';
      index += 1;
      start = index + 1;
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
    const insidePack = target === packDir || target.startsWith(`${packDir}${sep}`);
    if (insidePack) {
      if (!existsSync(target)) {
        return { code: 'bad_pack', detail: `imports ${spec}, which is not on disk` };
      }
      // A file inside the pack can be a link to one outside it. The entry is
      // confined by `confineEntry`; an import is the same escape with another
      // name, so the real path is what decides. The two vocabulary modules are
      // still allowed because importing them is allowed anyway.
      const realTarget = realpathSync(target);
      const realPack = realpathSync(packDir);
      if (realTarget !== realPack && !realTarget.startsWith(`${realPack}${sep}`)) {
        if (VOCABULARY.has(realTarget)) return {};
        return { code: 'layer_capability', detail: `imports ${spec}, which resolves outside the pack` };
      }
      return { follow: target };
    }
    if (existsSync(target) && VOCABULARY.has(realpathSync(target))) return {};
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

export function scanSurface(entryPath, options = {}) {
  const { limit = 200 } = assertOptions(options, 'scanSurface');
  if (!Number.isInteger(limit) || limit < 1) {
    refuse('bad_usage', 'a surface scan limit is a positive whole number of files');
  }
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
      source = readTextFile(file, 'bad_manifest');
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

    // A dynamic import with a literal specifier is an import, and it has no
    // `from`, so the patterns above cannot see it: `await import('node:fs')`
    // reaches the host in one line and reads as no import at all. The literal
    // is classified like any other specifier. Only a specifier that is not a
    // literal is refused for being unreadable, because that one cannot be
    // classified at all.
    for (const match of noComments.matchAll(DYNAMIC_RE)) {
      const after = noComments.slice(match.index + match[0].length).replace(/^\s+/, '');
      const quote = after[0];
      const end = quote === "'" || quote === '"' ? after.indexOf(quote, 1) : -1;
      if (end === -1) {
        record(file, 'a computed import cannot be audited, so the pack is not loaded');
        continue;
      }
      const verdict = classify(after.slice(1, end), file, packDir);
      if (verdict.follow) queue.push(verdict.follow);
      else if (verdict.code) record(file, verdict.detail, verdict.code);
    }

    for (const [pattern, name, why] of HOST_GLOBALS) {
      if (pattern.test(noStrings)) record(file, `${name}: ${why}`);
    }
  }

  // A scan that stopped before the queue emptied did not pass, it ran out of
  // budget. The limit exists so one pack cannot make the gate read a tree
  // forever, and a pack can bury the import it wants past any file count, so
  // running out is a refusal rather than a clean report.
  if (queue.length > 0) {
    record(start, `the scan stopped after ${files.length} file(s) with ${queue.length} still to read`);
  }

  return { ok: findings.length === 0, findings, files };
}

export function assertSurface(entryPath, options = {}) {
  const { name = null, limit = 200 } = assertOptions(options, 'assertSurface');
  const report = scanSurface(entryPath, { limit });
  if (report.ok) return report;
  const [first] = report.findings;
  const rest = report.findings.length > 1 ? ` (and ${report.findings.length - 1} more)` : '';
  refuse(first.code, `${name ?? basename(dirname(entryPath))}: ${first.detail}${rest}`);
  return report;
}

// The pack's own directory is the unit of trust, so the entry the manifest
// names is read inside it. `entry: "../../src/ledger.mjs"` would otherwise hand
// the scan a different root and the pack would be the frame; a symlink in the
// pack that points out is the same escape with a file's blessing, so the check
// is on where the file really is. A missing entry is not refused here: the
// caller owns that message, and it has the manifest in hand.
export function confineEntry(dir, entry) {
  const base = resolve(dir);
  // SPEC v1 makes the entry required, and the lint already refuses a manifest
  // without one. A default here would be a second opinion: a pack the lint
  // rejects would still run, under a name it never chose.
  if (typeof entry !== 'string' || entry.length === 0) {
    refuse('missing_entry', `${basename(base)}: pack.json names no entry`);
  }
  const target = resolve(base, entry);
  if (!target.startsWith(`${base}${sep}`)) {
    refuse('bad_manifest', `entry ${entry} is outside ${basename(base)}`);
  }
  if (!existsSync(target)) return target;
  let realBase;
  let realTarget;
  try {
    realBase = realpathSync(base);
    realTarget = realpathSync(target);
  } catch (error) {
    refuse('bad_manifest', `entry ${entry} cannot be resolved inside ${basename(base)}: ${errorText(error)}`);
  }
  if (!realTarget.startsWith(`${realBase}${sep}`)) {
    refuse('bad_manifest', `entry ${entry} resolves outside ${basename(base)}`);
  }
  return target;
}

// Node decides whether a .js file is a module by the nearest package.json, and
// a pack entry is an ES module. A .js entry under `"type": "commonjs"` throws a
// SyntaxError out of the import, which the CLI can only report as an engine bug
// on a file the caller named. Naming the file .mjs loads it whatever the parent
// says, so the loader refuses the explicit CommonJS case with the fix instead
// of letting the stack speak. A package with no type is left to Node's syntax
// detection; .mjs is still the portable name, and the docs teach it. The lint
// reads the same answer, because a clean report for a pack the loader refuses
// is the drift this gate exists to prevent.
export function moduleEntryProblem(entryPath) {
  const file = basename(entryPath);
  if (/\.mjs$/i.test(file)) return null;
  if (/\.cjs$/i.test(file)) {
    return `${entryPath} is CommonJS, and a pack entry is an ES module; name it .mjs`;
  }
  if (!/\.js$/i.test(file)) {
    return `${entryPath} is not an ES module file; a pack entry ends in .mjs, or .js inside a package that sets "type": "module"`;
  }
  let dir = dirname(entryPath);
  for (;;) {
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest)) {
      let type;
      try {
        // package.json decides how Node reads the entry, so it is a control
        // file: a link to another package's manifest is not this pack's
        // answer about its own module type.
        type = readJsonFile(manifest, 'bad_manifest', { noFollow: true }).value?.type;
      } catch {
        return `${manifest} is not a readable JSON file, so ${file} cannot be read as a module`;
      }
      if (type === 'module') return null;
      if (type === 'commonjs') {
        return `${entryPath} is a .js file under a package that sets "type": "commonjs", and a pack entry is an ES module; name it .mjs or set "type": "module" in ${manifest}`;
      }
      if (type !== undefined) {
        return `${manifest} sets "type": ${JSON.stringify(type)}, which Node does not accept; a pack entry is an ES module, so set "type": "module" or name it .mjs`;
      }
      return null;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function assertModuleEntry(entryPath) {
  const problem = moduleEntryProblem(entryPath);
  if (problem) refuse('bad_manifest', problem);
}
