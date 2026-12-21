#!/usr/bin/env node
/**
 * Changelog gate.
 *
 * CHANGELOG.md claims to be Keep a Changelog 1.1.0, and three readers trust
 * that claim: the publish ladder (which extracts the `[<version>]` section as
 * the GitHub release body and refuses an empty one), npm (which ships the file
 * only if `files` names it), and a human deciding whether to upgrade.
 *
 * The format drifted anyway, and every way it drifted was invisible: 0.4.0
 * carried prose above its first `###`, 0.3.0 and 0.2.0 carried two `### Added`
 * blocks (a reader sees the first list and stops), and the version headings
 * linked to nothing. Rule #3: caught more than twice, it becomes a gate.
 *
 * Checks:
 *   - `# Changelog` then the Keep a Changelog + SemVer intro
 *   - `## [Unreleased]` first, then released versions `## [X.Y.Z] - YYYY-MM-DD`
 *   - versions descend, no duplicates
 *   - every version opens at least one `### <type>`, type from the allowed set,
 *     no type twice in a version, types in canonical order
 *   - no content between a version heading and its first `###` (prose there
 *     belongs to a type, or it is not in the changelog)
 *   - every heading has a link reference and every reference a heading
 *   - the newest released section is the package version
 *   - package.json ships the file (`files` carries CHANGELOG.md)
 *   - `[Unreleased]` is empty, because an entry is a file in `changelog.d/`
 *     (`scripts/changelog-fragments.cjs` has why: a shared append point makes
 *     every second PR CONFLICTING, and a merge driver cannot fix a server-side
 *     merge), and every fragment there is a type and a bullet
 *
 * Exit 1 on any violation, evidence inline.
 */
const fs = require('fs');
const path = require('path');

// --root <dir> checks a tree other than this one (tests + adopters), the
// family gate convention (coreforge lib/root.cjs).
const rootArg = process.argv.indexOf('--root');
const ROOT = rootArg !== -1 ? path.resolve(process.argv[rootArg + 1]) : path.resolve(__dirname, '..');

const fragments = require('./changelog-fragments.cjs');

const TYPES = fragments.TYPES;
const problems = [];
const file = path.join(ROOT, 'CHANGELOG.md');

if (!fs.existsSync(file)) {
    console.error('CHANGELOG: FAIL (no CHANGELOG.md - a release with no notes is a release nobody can read)');
    process.exit(1);
}

const text = fs.readFileSync(file, 'utf8');
const lines = text.split('\n');

if (!/^# Changelog\s*$/.test(lines[0] || '')) problems.push('line 1: expected the "# Changelog" title');

const intro = lines.slice(1).join('\n').split('\n## [')[0];
if (!intro.includes('keepachangelog.com')) problems.push('intro: does not cite keepachangelog.com (the format it claims to follow)');
if (!intro.includes('semver.org')) problems.push('intro: does not cite semver.org (the versioning it claims to follow)');

// -- walk the version sections -------------------------------------------
const versions = [];
let cur = null;
lines.forEach((line, i) => {
    const n = i + 1;
    const v = line.match(/^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?\s*$/);
    if (v) {
        cur = { id: v[1], date: v[2] || null, line: n, types: [], stray: [] };
        versions.push(cur);
        return;
    }
    if (/^## /.test(line)) {
        problems.push(`line ${n}: "## ${line.slice(3).trim()}" is not a version heading (expected "## [X.Y.Z] - YYYY-MM-DD")`);
        return;
    }
    if (!cur) return;
    const t = line.match(/^### (.+?)\s*$/);
    if (t) {
        if (!TYPES.includes(t[1])) problems.push(`line ${n}: "### ${t[1]}" is not a Keep a Changelog type (allowed: ${TYPES.join(', ')})`);
        if (cur.types.includes(t[1])) problems.push(`line ${n}: "${t[1]}" appears twice in [${cur.id}] - merge the two lists, a reader stops at the first`);
        cur.types.push(t[1]);
        return;
    }
    if (!line.trim()) return;
    // Content outside any `###` block. Link references at the bottom are the
    // one exception; they are collected and validated below.
    if (/^\[[^\]]+\]:\s+\S+/.test(line)) return;
    if (!cur.types.length) cur.stray.push(n);
});

if (!versions.length) problems.push('no version sections (expected "## [Unreleased]" first)');
else if (versions[0].id !== 'Unreleased') problems.push(`line ${versions[0].line}: the first section must be [Unreleased] (got [${versions[0].id}])`);

const released = versions.filter((v) => v.id !== 'Unreleased');
for (const v of released) {
    if (!v.date) problems.push(`line ${v.line}: [${v.id}] has no date (expected "## [${v.id}] - YYYY-MM-DD")`);
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) problems.push(`line ${v.line}: [${v.id}] date "${v.date}" is not YYYY-MM-DD`);
}
for (const v of versions) {
    // `[Unreleased]` is the one section that is allowed to be empty: it is where
    // the next change lands, and after a cut there is nothing to put in it. A
    // released version with no `###` is a cut nobody can read, which is what the
    // rule is for, so only that is refused.
    if (!v.types.length && v.id !== 'Unreleased') problems.push(`line ${v.line}: [${v.id}] has no "### <type>" section`);
    if (v.stray.length) problems.push(`line ${v.stray[0]}: [${v.id}] has content before its first "###" (move it under a type: ${TYPES.slice(0, 6).join(', ')})`);
    const idx = v.types.map((t) => TYPES.indexOf(t)).filter((n) => n !== -1);
    for (let i = 1; i < idx.length; i++) {
        if (idx[i - 1] > idx[i]) {
            problems.push(`line ${v.line}: [${v.id}] puts "### ${v.types[i]}" after "### ${v.types[i - 1]}" (canonical order: ${TYPES.join(', ')})`);
            break;
        }
    }
}

// `[Unreleased]` is now a placeholder, not a place to write. The entries live in
// `changelog.d/`, one file per change, so two branches never touch one file, and
// `version:set` folds them into the section it dates.
const unreleased = versions.find((v) => v.id === 'Unreleased');
if (unreleased && unreleased.types.length) {
    problems.push(`line ${unreleased.line}: [Unreleased] carries "### ${unreleased.types[0]}" - an entry is a file in changelog.d/, folded in by version:set`);
}

const open = fragments.read(ROOT);
problems.push(...open.problems);

const semver = (s) => {
    const m = s.match(/^(\d+)\.(\d+)\.(\d+)$/);
    return m ? m.slice(1).map(Number) : null;
};
const seen = new Set();
for (const v of released) {
    if (seen.has(v.id)) problems.push(`line ${v.line}: [${v.id}] appears twice`);
    seen.add(v.id);
    if (!semver(v.id)) problems.push(`line ${v.line}: [${v.id}] is not a MAJOR.MINOR.PATCH version`);
}
for (let i = 1; i < released.length; i++) {
    const a = semver(released[i - 1].id);
    const b = semver(released[i].id);
    if (!a || !b) continue;
    const cmp = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    if (cmp <= 0) problems.push(`line ${released[i].line}: [${released[i].id}] must come after [${released[i - 1].id}] (newest first)`);
}

// -- link references ------------------------------------------------------
const refs = new Set();
for (const line of lines) {
    const m = line.match(/^\[([^\]]+)\]:\s+(\S+)/);
    if (m) refs.add(m[1]);
}
for (const v of versions) {
    if (!refs.has(v.id)) problems.push(`line ${v.line}: [${v.id}] has no link reference at the bottom (add "[${v.id}]: https://...")`);
}
for (const r of refs) {
    if (!versions.some((v) => v.id === r)) problems.push(`link reference [${r}] names no version section`);
}

// -- the package agrees ---------------------------------------------------
const pkgFile = path.join(ROOT, 'package.json');
if (fs.existsSync(pkgFile)) {
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    if (released.length && pkg.version !== released[0].id) {
        problems.push(`package.json is ${pkg.version} but the newest changelog section is [${released[0].id}] (npm run version:set keeps them one)`);
    }
    const files = Array.isArray(pkg.files) ? pkg.files : [];
    if (!files.includes('CHANGELOG.md')) {
        problems.push('package.json "files" does not carry CHANGELOG.md, so npm ships the package without its notes');
    }
}

if (problems.length) {
    console.error(`CHANGELOG: FAIL (${problems.length} issue${problems.length === 1 ? '' : 's'} in ${versions.length} section${versions.length === 1 ? '' : 's'})`);
    for (const p of problems) console.error('  ' + p);
    process.exit(1);
}
console.log(
    `CHANGELOG: PASS (${versions.length} sections, ${versions.length - 1} released, ${open.fragments.length} fragment${open.fragments.length === 1 ? '' : 's'} open, npm ships the file)`,
);
