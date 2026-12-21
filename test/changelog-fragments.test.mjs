// A changelog entry used to be a bullet under `[Unreleased]`, which is one
// address in one file, so two branches that both added an entry edited the same
// lines and every second PR was CONFLICTING DIRTY. A merge driver does not fix
// it: the merge a PR runs happens on the server and ignores `.gitattributes`
// (probed on this repository, two branches, one line each, `merge=union`
// declared, still CONFLICTING). So an entry is a file in `changelog.d/`, and
// these are the rules that make that safe: a fragment is a type and a bullet,
// `[Unreleased]` is empty, and a cut consumes what it folds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const fragments = require('../scripts/changelog-fragments.cjs');

const gate = path.resolve(import.meta.dirname, '../scripts/check-changelog.cjs');
const HEAD = '# Changelog\n\nAll notable changes are documented here.\n\nFollows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [SemVer](https://semver.org/spec/v2.0.0.html).\n\n';

const changelog = (unreleased = '') =>
    `${HEAD}## [Unreleased]\n${unreleased}\n## [1.0.0] - 2026-12-20\n\n### Fixed\n- Something.\n\n[Unreleased]: https://example.test/compare/v1.0.0...HEAD\n[1.0.0]: https://example.test/releases/tag/v1.0.0\n`;

const tree = ({ files = {}, text = changelog() } = {}) => {
    const root = mkdtempSync(path.join(tmpdir(), 'changelog-fragments-'));
    writeFileSync(path.join(root, 'CHANGELOG.md'), text);
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'gate', version: '1.0.0', files: ['CHANGELOG.md'] }));
    if (Object.keys(files).length) {
        mkdirSync(path.join(root, 'changelog.d'));
        for (const [name, body] of Object.entries(files)) writeFileSync(path.join(root, 'changelog.d', name), body);
    }
    return root;
};

const check = (options) => {
    const root = tree(options);
    try {
        return spawnSync('node', [gate, '--root', root], { encoding: 'utf8' });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
};

test('an entry is a file, so the gate reads it there and not in the release section', () => {
    const result = check({ files: { '56-a-thing.md': '### Added\n- **A thing** (`src/thing.mjs`): why it exists.\n' } });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /1 fragment open/);
});

test('a fragment that is not a type and a bullet is refused, and the gate says which file', () => {
    const cases = [
        ['unknown-type.md', '### Shiny\n- x\n', /not a Keep a Changelog type/],
        ['no-bullet.md', '### Added\n', /"### Added" has no bullet/],
        ['prose.md', '### Added\nthis is not a bullet\n', /is not a bullet under a "### <type>"/],
        ['orphan.md', '- a bullet with no heading\n', /a bullet before its first "### <type>"/],
        ['empty.md', '', /no "### <type>" section/],
        ['Not-Lowercase.md', '### Added\n- x\n', /a fragment name is lowercase/],
    ];
    for (const [name, body, why] of cases) {
        const result = check({ files: { [name]: body } });
        assert.equal(result.status, 1, `${name} should be refused`);
        assert.match(result.stderr, why, name);
    }
});

test('[Unreleased] is not a place to write, so a bullet there is refused and pointed at changelog.d', () => {
    const result = check({ text: changelog('\n### Added\n- a bullet that would conflict\n') });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /\[Unreleased\] carries "### Added" - an entry is a file in changelog\.d\//);
});

test('two fragments of one type fold into one section, in canonical type order', () => {
    const body = fragments.render([
        { name: 'b.md', blocks: [{ type: 'Fixed', bullets: ['- second'] }] },
        { name: 'a.md', blocks: [{ type: 'Added', bullets: ['- first'] }] },
        { name: 'c.md', blocks: [{ type: 'Added', bullets: ['- third'] }] },
    ]);
    assert.equal(body, '### Added\n- first\n- third\n\n### Fixed\n- second\n');
});

test('a fold consumes what it folds, so a cut cannot ship one entry twice', () => {
    const root = tree({ files: { 'a.md': '### Added\n- one\n', 'b.md': '### Changed\n- two\n' } });
    try {
        const first = fragments.fold(root);
        assert.equal(first.count, 2);
        assert.equal(first.body, '### Added\n- one\n\n### Changed\n- two\n');
        assert.deepEqual(readdirSync(path.join(root, 'changelog.d')), []);
        const second = fragments.fold(root);
        assert.equal(second.count, 0);
        assert.equal(second.body, '');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('a fold refuses a tree whose fragments are already wrong, before it deletes anything', () => {
    const root = tree({ files: { 'bad.md': '### Shiny\n- x\n' } });
    try {
        assert.throws(() => fragments.fold(root), /not a Keep a Changelog type/);
        assert.deepEqual(readdirSync(path.join(root, 'changelog.d')), ['bad.md'], 'a refused fold keeps its evidence');
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
