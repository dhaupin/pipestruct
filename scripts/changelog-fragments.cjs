#!/usr/bin/env node
/**
 * Changelog fragments.
 *
 * Why: CHANGELOG.md is append-only at one address, so two branches that both add
 * an entry under `[Unreleased]` edit the same lines and every second PR is
 * `CONFLICTING DIRTY`. `.gitattributes` with `merge=union` does not help: the
 * server-side merge that a PR runs ignores merge drivers (probed on this
 * repository, two branches adding one line each, still CONFLICTING). So the only
 * fix that survives a merge queue is for a change to add a file nobody else is
 * touching.
 *
 * An entry is a file in `changelog.d/` and `[Unreleased]` stays empty until
 * `version:set` folds the fragments into the section it dates. A fragment is a
 * type heading and at least one bullet:
 *
 *   ### Added
 *   - **A thing** (`src/thing.mjs`): why it exists.
 *
 * The name is `<pr>-<slug>.md` when the number is known, lowercase either way,
 * so two branches sort apart and never share a file.
 */
const fs = require('fs');
const path = require('path');

// The Keep a Changelog order, which is also the order a folded section uses.
const TYPES = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security', 'Notes'];
const NAME = /^[a-z0-9][a-z0-9._-]*\.md$/;

const dirOf = (root) => path.join(root, 'changelog.d');

function names(root) {
  const dir = dirOf(root);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith('.md')).sort();
}

function parse(name, text, problems) {
  const blocks = [];
  let current = null;
  for (const line of text.split('\n')) {
    const heading = line.match(/^### (.+?)\s*$/);
    if (heading) {
      if (!TYPES.includes(heading[1])) {
        problems.push(`changelog.d/${name}: "### ${heading[1]}" is not a Keep a Changelog type (allowed: ${TYPES.join(', ')})`);
      }
      current = { type: heading[1], bullets: [] };
      blocks.push(current);
      continue;
    }
    if (!line.trim()) continue;
    if (!line.startsWith('- ')) {
      problems.push(`changelog.d/${name}: "${line.trim().slice(0, 60)}" is not a bullet under a "### <type>"`);
      continue;
    }
    if (!current) {
      problems.push(`changelog.d/${name}: a bullet before its first "### <type>"`);
      continue;
    }
    current.bullets.push(line);
  }
  if (!blocks.length) problems.push(`changelog.d/${name}: no "### <type>" section`);
  for (const block of blocks) {
    if (!block.bullets.length) problems.push(`changelog.d/${name}: "### ${block.type}" has no bullet`);
  }
  return blocks;
}

/** Every fragment, sorted by name, with every problem the gate would report. */
function read(root) {
  const problems = [];
  const fragments = [];
  for (const name of names(root)) {
    if (!NAME.test(name)) {
      problems.push(`changelog.d/${name}: a fragment name is lowercase letters, digits, dot, dash or underscore, ending .md`);
      continue;
    }
    fragments.push({ name, blocks: parse(name, fs.readFileSync(path.join(dirOf(root), name), 'utf8'), problems) });
  }
  return { fragments, problems };
}

/** The markdown body a released section carries: one heading per type, canonical order. */
function render(fragments) {
  const byType = new Map();
  for (const fragment of fragments) {
    for (const block of fragment.blocks) {
      if (!byType.has(block.type)) byType.set(block.type, []);
      byType.get(block.type).push(...block.bullets);
    }
  }
  const sections = TYPES.filter((type) => byType.has(type));
  return sections.map((type) => `### ${type}\n${byType.get(type).join('\n')}\n`).join('\n');
}

/**
 * Render the fragments into a body and consume them, so a cut cannot fold the
 * same entry twice.
 *
 * @param {string} root
 * @param {{remove?: boolean}} options
 * @returns {{body: string, count: number}}
 */
function fold(root, { remove = true } = {}) {
  const { fragments, problems } = read(root);
  if (problems.length) {
    const error = new Error(problems.join('\n'));
    error.problems = problems;
    throw error;
  }
  const body = render(fragments);
  if (remove) {
    for (const fragment of fragments) fs.unlinkSync(path.join(dirOf(root), fragment.name));
  }
  return { body, count: fragments.length };
}

module.exports = { TYPES, NAME, names, read, render, fold };
