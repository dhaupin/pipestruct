// The gate demanded a `### <type>` in every section, `[Unreleased]` included -
// and `[Unreleased]` is the one section that is meant to be empty after a cut,
// because the next change has not happened yet. A release therefore landed with
// a red gate, and the two ways out were to lie in the changelog or to stop
// running the gate. The rule applies to released versions, which is what it was
// written for: a cut nobody can read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const script = path.resolve(import.meta.dirname, '../scripts/check-changelog.cjs');

const HEAD = '# Changelog\n\nAll notable changes are documented here.\n\nFollows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [SemVer](https://semver.org/spec/v2.0.0.html).\n\n';

const check = (changelog) => {
    const root = mkdtempSync(path.join(tmpdir(), 'changelog-gate-'));
    try {
        writeFileSync(path.join(root, 'CHANGELOG.md'), changelog);
        writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'gate', version: '1.0.0', files: ['CHANGELOG.md'] }));
        return spawnSync('node', [script, '--root', root], { encoding: 'utf8' });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
};

test('an empty Unreleased section passes, because the next change has not happened', () => {
    const result = check(`${HEAD}## [Unreleased]\n\n## [1.0.0] - 2026-12-20\n\n### Fixed\n- Something.\n\n[Unreleased]: https://example.test/compare/v1.0.0...HEAD\n[1.0.0]: https://example.test/releases/tag/v1.0.0\n`);
    assert.equal(result.status, 0, result.stderr);
});

test('a released version with no type section is still refused', () => {
    const result = check(`${HEAD}## [Unreleased]\n\n## [1.0.0] - 2026-12-20\n\n[Unreleased]: https://example.test/compare/v1.0.0...HEAD\n[1.0.0]: https://example.test/releases/tag/v1.0.0\n`);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /\[1\.0\.0\] has no "### <type>" section/);
});
