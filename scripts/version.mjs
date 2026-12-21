#!/usr/bin/env node
// One number, declared in two places a person edits and enforced everywhere.
//
// The version truth is package.json. It is repeated where a reader or a runtime
// needs it without loading the package: `src/verbs.mjs` for the CLI's `--version`
// and the site's front matter, and each shipped manifest so a pack knows what
// train it rode in on. A repeated number is a number that drifts, so this script
// owns the repetition: `set` writes every copy, `check` refuses when any copy
// disagrees, and CI runs `check` so a hand-edited package.json cannot ship with
// a stale doc.
//
//   node scripts/version.mjs check        # exit 1 and list every mismatch
//   node scripts/version.mjs set 0.2.0    # write every copy, date the changelog

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import fragments from './changelog-fragments.cjs';

const { fold } = fragments;

const root = new URL('..', import.meta.url).pathname;
const at = (path) => join(root, path);
const rel = (path) => relative(root, path);

const MANIFESTS = [
  'packs/public/*/pack.json',
  'connectors/*/connector.json',
  'adapters/*/adapter.json',
  'srv/http/srv.json',
  'factory.json',
];

const walk = (dir) => {
  const found = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...walk(path));
    else found.push(path);
  }
  return found;
};

// `packs/public/*/pack.json` is a two-level pattern, so it gets expanded by
// hand rather than by a glob dependency the engine would have to carry.
const manifestPaths = () => {
  const paths = [];
  for (const pattern of MANIFESTS) {
    if (!pattern.includes('*')) {
      paths.push(at(pattern));
      continue;
    }
    const [head, , tail] = pattern.split('/');
    const base = at(head);
    for (const entry of readdirSync(base)) {
      const candidate = join(base, entry, tail);
      try {
        if (statSync(candidate).isFile()) paths.push(candidate);
      } catch {
        // a directory without the manifest is not a mismatch
      }
    }
  }
  return paths;
};

const docPaths = () => walk(at('docs')).filter((path) => path.endsWith('.md'));

const readVersion = () => JSON.parse(readFileSync(at('package.json'), 'utf8')).version;

// Every copy, as { path, found, write(next) }. The `write` closures are what
// makes `set` a single pass rather than a second implementation.
const copies = () => {
  const out = [];

  const pkgPath = at('package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  out.push({
    path: rel(pkgPath),
    found: pkg.version,
    write: (next) => {
      pkg.version = next;
      writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    },
  });

  // The lockfile repeats the root version twice, and `npm ci` in the publish
  // lane installs from this file. It sat at 0.4.0 through the 0.9.0 cut because
  // nothing read it, which is the drift this script exists to refuse.
  const lockPath = at('package-lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  const writeLock = (next) => {
    lock.version = next;
    if (lock.packages && lock.packages['']) lock.packages[''].version = next;
    writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  };
  out.push({ path: rel(lockPath), found: lock.version, write: writeLock });
  if (lock.packages && lock.packages['']) {
    out.push({ path: `${rel(lockPath)} packages[""]`, found: lock.packages[''].version, write: writeLock });
  }

  const verbsPath = at('src/verbs.mjs');
  const verbs = readFileSync(verbsPath, 'utf8');
  const verbsMatch = verbs.match(/export const VERSION = '([^']+)';/);
  if (verbsMatch) {
    out.push({
      path: rel(verbsPath),
      found: verbsMatch[1],
      write: (next) => writeFileSync(verbsPath, verbs.replace(/export const VERSION = '[^']+';/, `export const VERSION = '${next}';`)),
    });
  }

  // The README's title carries the version, and it sat at 0.1.0 through two
  // releases because nothing read it. It is a copy, so it is synced like one.
  const readmePath = at('README.md');
  const readme = readFileSync(readmePath, 'utf8');
  const readmeMatch = readme.match(/^# pipestruct (\S+)$/m);
  if (readmeMatch) {
    out.push({
      path: rel(readmePath),
      found: readmeMatch[1],
      write: (next) => writeFileSync(readmePath, readme.replace(/^# pipestruct \S+$/m, `# pipestruct ${next}`)),
    });
  }

  for (const docPath of docPaths()) {
    const text = readFileSync(docPath, 'utf8');
    const match = text.match(/^version: ([^\s]+)$/m);
    if (!match) continue;
    out.push({
      path: rel(docPath),
      found: match[1],
      write: (next) => writeFileSync(docPath, text.replace(/^version: [^\s]+$/m, `version: ${next}`)),
    });
  }

  for (const manifestPath of manifestPaths()) {
    const text = readFileSync(manifestPath, 'utf8');
    let manifest;
    try {
      manifest = JSON.parse(text);
    } catch {
      continue;
    }
    if (typeof manifest.version !== 'string') continue;
    out.push({
      path: rel(manifestPath),
      found: manifest.version,
      write: (next) => {
        manifest.version = next;
        writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      },
    });
  }

  return out;
};

const command = process.argv[2] ?? 'check';

if (command === 'check') {
  const truth = readVersion();
  const all = copies();
  const wrong = all.filter((copy) => copy.found !== truth);
  if (wrong.length === 0) {
    console.log(`version consistent: ${truth} in ${all.length} place(s)`);
    process.exit(0);
  }
  console.error(`version drift: package.json says ${truth}`);
  for (const copy of wrong) console.error(`  ${copy.path}: ${copy.found}`);
  process.exit(1);
}

if (command === 'set') {
  const next = process.argv[3];
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(next ?? '')) {
    console.error('version: set needs a semver, e.g. 0.2.0');
    process.exit(2);
  }
  const previous = readVersion();
  if (previous === next) {
    console.log(`version already ${next}`);
  }
  const all = copies();
  for (const copy of all) copy.write(next);

  // The changelog is a copy too, and the one a reader trusts. `set` dates the
  // section that is about to ship and opens a fresh Unreleased above it, so the
  // release notes the publish ladder extracts are never a guess.
  // The changelog section is opened once. `set` is idempotent on purpose: a
  // second run at the same version must not mint a second heading, and a version
  // that already has a section keeps the one it has.
  // The entries live in `changelog.d/`, one file per change, because a shared
  // append point under `[Unreleased]` makes every second PR CONFLICTING and a
  // merge driver cannot fix a merge the server runs. So a cut is where the
  // fragments become prose: render them into the section it dates, consume
  // them, and leave `[Unreleased]` empty again.
  const changelogPath = at('CHANGELOG.md');
  const changelog = readFileSync(changelogPath, 'utf8');
  const dated = new Date().toISOString().slice(0, 10);
  const already = new RegExp(`^## \\[${next.replaceAll('.', '\\.')}\\]`, 'm').test(changelog);
  if (!already) {
    const unreleased = changelog.match(/^## \[Unreleased\][ \t]*\n([\s\S]*?)(?=^## \[)/m);
    if (!unreleased) {
      console.error('version: set refused: CHANGELOG.md has no [Unreleased] section to open a release above');
      process.exit(1);
    }
    // Prose that is already in `[Unreleased]` is carried into the release rather
    // than dropped, so a tree that predates the fragments still cuts cleanly.
    const legacy = unreleased[1].trim();
    let folded;
    try {
      folded = fold(root);
    } catch (error) {
      console.error(`version: set refused: ${error.message}`);
      process.exit(1);
    }
    const body = [folded.body.trim(), legacy].filter(Boolean).join('\n\n');
    if (!body) {
      console.error('version: set refused: nothing to release - no fragment in changelog.d/ and no entry in [Unreleased]');
      process.exit(1);
    }
    const section = `## [Unreleased]\n\n## [${next}] - ${dated}\n\n${body}\n\n`;
    let updated = changelog.replace(/^## \[Unreleased\][ \t]*\n[\s\S]*?(?=^## \[)/m, section);
    // The reference block is part of the format the gate checks, so a cut that
    // leaves it stale is a red gate on the release commit: `[Unreleased]` moves
    // to the version that just shipped, and that version gets its own compare
    // link against the one before it.
    const repo = (JSON.parse(readFileSync(at('package.json'), 'utf8')).repository?.url ?? '')
      .replace(/^git\+/, '')
      .replace(/\.git$/, '');
    if (repo) {
      updated = updated.replace(/^\[Unreleased\]: .*$/m, `[Unreleased]: ${repo}/compare/v${next}...HEAD\n[${next}]: ${repo}/compare/v${previous}...v${next}`);
    }
    writeFileSync(changelogPath, updated);
    console.log(`changelog: folded ${folded.count} fragment${folded.count === 1 ? '' : 's'} into [${next}]`);
  }

  console.log(`version ${previous} -> ${next} in ${all.length} place(s), changelog ${already ? 'already has a section' : `dated ${dated}`}`);
  process.exit(0);
}

console.error(`version: unknown command ${command} (check | set <semver>)`);
process.exit(2);
