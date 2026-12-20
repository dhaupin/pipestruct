import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { packFromTable } from '../src/table.mjs';

// A dialect manifest is how a port states what it covers. The point of checking
// it here rather than trusting it is that a claim nobody tests drifts: a port
// can skip a case for a good reason and forget to say so, or say it and keep
// passing. The manifest makes the skip a rule, the report proves the rule held,
// and this test is the gate between them.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const caseDir = join(root, 'spec', 'conformance', 'cases');
const portsDir = join(root, 'ports');

const MODULES = [
  'refusals', 'contract', 'levers', 'table', 'renderings', 'trace', 'harness',
  'ledger', 'mash', 'hooks', 'worker', 'fabric', 'services',
];

// A skip has to be expressible as a rule over the case file, so that the set
// the manifest predicts can be computed independently of the port's own report.
const SKIP_RULES = {
  'given.pack is a string': (item) => typeof item.given.pack === 'string',
};

const cases = readdirSync(caseDir)
  .filter((name) => name.endsWith('.json'))
  .sort()
  .map((name) => ({ file: name, ...JSON.parse(readFileSync(join(caseDir, name), 'utf8')) }));

const spec = JSON.parse(readFileSync(join(root, 'spec', 'refusals.json'), 'utf8'));

// The demo the parity check uses. It is small on purpose: coalescing, a serial
// forward, a merge flush and a deferral cover every field a receipt carries, so
// a port that gets `at` or `attribution` wrong cannot pass by accident.
const PARITY_PACK = {
  id: 'parity-demo',
  fallback: { verdict: 'HELD', action: 'forward', reason: 'no rule for this event' },
  rules: [
    { when: { class: 'coalescible' }, then: { verdict: 'HELD', action: 'merge', reason: 'writes merge' } },
    { when: { class: 'serial' }, then: { verdict: 'BOUNDED', action: 'forward', reason: 'serial is paced' } },
  ],
};
const PARITY_EVENTS = [
  { id: 'e1', key: 'a', class: 'coalescible', seq: 0, payload: { v: 1 } },
  { id: 'e2', key: 'a', class: 'coalescible', seq: 1, payload: { v: 2 } },
  { id: 'e3', key: 'b', class: 'serial', seq: 2, payload: { v: 3 } },
];

const portDirs = readdirSync(portsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const manifests = portDirs
  .filter((dir) => existsSync(join(portsDir, dir, 'dialect.json')))
  .map((dir) => ({ dir, path: join(portsDir, dir, 'dialect.json'), manifest: JSON.parse(readFileSync(join(portsDir, dir, 'dialect.json'), 'utf8')) }));

const filesUnder = (dir) => readdirSync(join(portsDir, dir), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(join(portsDir, dir), join(entry.parentPath ?? entry.path, entry.name)));

test('every port states what it covers', () => {
  for (const dir of portDirs) {
    assert.ok(
      existsSync(join(portsDir, dir, 'dialect.json')),
      `ports/${dir} has no dialect.json, so nothing says what it skips or why`,
    );
  }
});

for (const { dir, manifest } of manifests) {
  test(`${manifest.id} names a language and a family it belongs to`, () => {
    assert.equal(manifest.dialect, 1, 'the manifest version must be the integer 1');
    assert.match(manifest.language, /^[a-z][a-z0-9-]*$/, 'language must be a lowercase id');
    assert.match(manifest.id, /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/, 'id must be family.name');
    assert.equal(manifest.id.split('.')[0], manifest.language, `id ${manifest.id} must start with ${manifest.language}`);
    assert.equal(manifest.prefix, spec.prefix, 'a port that renders a different prefix is not substitutable');
    assert.equal(manifest.codes, 'spec/refusals.json', 'the vocabulary has one address, and a port names it');
    assert.ok(existsSync(join(root, manifest.codes)), `the vocabulary file ${manifest.codes} is missing`);
  });

  test(`${manifest.id} claims only modules that exist and no module twice`, () => {
    assert.ok(Array.isArray(manifest.run) && manifest.run.length > 0, 'a manifest names how to run its own suite');
    const claimed = [...manifest.implements, ...manifest.not_ported];
    for (const name of claimed) {
      assert.ok(MODULES.includes(name), `${name} is not a module of this engine`);
    }
    assert.equal(new Set(claimed).size, claimed.length, 'a module is either ported or not, not both');
    const files = filesUnder(dir).map((path) => path.replace(/\.[a-z]+$/, '').split(/[\\/]/).pop());
    for (const name of manifest.implements) {
      assert.ok(files.includes(name), `${manifest.id} implements ${name} but ports/${dir} has no such module`);
    }
  });

  test(`${manifest.id} skips exactly the cases its rule describes`, () => {
    assert.ok(SKIP_RULES[manifest.skips.when], `unknown skip rule: ${manifest.skips.when}`);
    assert.ok(manifest.skips.why.length > 20, 'a skip without a reason is an excuse');

    const [command, ...args] = manifest.run;
    const result = spawnSync(command, [...args, caseDir], { cwd: join(portsDir, dir), encoding: 'utf8' });
    assert.equal(result.error, undefined, `${command} is not on PATH, and a port cannot be skipped honestly`);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const report = JSON.parse(result.stdout);

    const predicted = cases.filter(SKIP_RULES[manifest.skips.when]).map((item) => item.id).sort();
    assert.deepEqual(
      report.skipped.map((item) => item.id).sort(),
      predicted,
      'the port skipped a case its manifest did not predict, or ran one it did',
    );
    assert.deepEqual(report.failed, [], 'the port disagreed with a case it claims to run');
    assert.equal(report.passed, cases.length - predicted.length, 'every case the rule does not skip must pass');
  });

  test(`${manifest.id} produces the receipts this engine produces, field for field`, () => {
    if (!Array.isArray(manifest.parity)) {
      assert.fail(`${manifest.id} declares no parity command, so nothing compares its receipts with this engine's`);
    }
    const scratch = mkdtempSync(join(tmpdir(), 'pipestruct-parity-'));
    const packPath = join(scratch, 'pack.json');
    const eventsPath = join(scratch, 'events.json');
    writeFileSync(packPath, JSON.stringify(PARITY_PACK));
    writeFileSync(eventsPath, JSON.stringify(PARITY_EVENTS));

    const here = runPipe({
      pack: packFromTable(PARITY_PACK),
      events: PARITY_EVENTS,
      rendering: resolveRendering(createRenderings(), 'virtual', {}),
      budget: createBudget(2),
    }).receipts;

    const [command, ...args] = manifest.parity;
    const result = spawnSync(command, [...args, '--pack', packPath, '--events', eventsPath, '--budget', '2'], {
      cwd: join(portsDir, dir),
      encoding: 'utf8',
    });
    assert.equal(result.error, undefined, `${command} is not on PATH`);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.deepEqual(JSON.parse(result.stdout).receipts, here);
  });

  test(`${manifest.id} carries the vocabulary the spec carries`, () => {
    const [command, ...args] = manifest.run;
    const result = spawnSync(command, [...args, caseDir], { cwd: join(portsDir, dir), encoding: 'utf8' });
    const report = JSON.parse(result.stdout);
    assert.equal(report.vocabulary.source, manifest.codes);
    assert.equal(report.vocabulary.codes, Object.keys(spec.codes).length, 'the port knows a different number of codes');
    assert.deepEqual(report.vocabulary.invented, [], 'a code the spec does not carry cannot be raised');
    assert.equal(report.vocabulary.rejects_unregistered, true, 'an unregistered code must come back as unregistered_code');
  });
}
