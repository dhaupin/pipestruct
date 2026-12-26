import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AGENT_FIELDS,
  AGENT_TOOLS,
  PERMISSION_MODES,
  agentFromFile,
  assertAgent,
  parseFrontMatter,
  windowMs,
} from '../src/agent.mjs';
import { SUBJECTS } from '../src/budget.mjs';
import { STAGE_NAMES } from '../src/stages.mjs';
import { isRefusal } from '../src/refusals.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const schema = JSON.parse(readFileSync(join(root, 'schemas/agent.json'), 'utf8'));
const code = (expected) => (error) => isRefusal(error) && error.code === expected;

const definition = (front, body = '# Agent\n') => `---\n${front}\n---\n${body}`;

test('the shipped boilerplate validates, gate and all', () => {
  const agent = agentFromFile(join(root, 'agents/pipestruct-gatekeeper.md'));
  assert.equal(agent.name, 'pipestruct-gatekeeper');
  assert.equal(agent.model, 'inherit');
  assert.equal(agent.permissionMode, 'confirm_risky');
  assert.deepEqual(agent.gate.stages, ['request/before', 'request/during', 'request/after']);
  assert.equal(agent.gate.budget.limit, 5000);
  assert.equal(windowMs(agent.gate.budget.window), 3_600_000);
  assert.ok(agent.body.includes('Procedure'), 'the prose survives the front matter split');
});

test('the JSON Schema and the validator read one vocabulary, so neither can drift', () => {
  assert.deepEqual([...schema.properties.tools.items.enum].sort(), [...AGENT_TOOLS].sort());
  assert.deepEqual(schema.properties.permission_mode.enum, [...PERMISSION_MODES]);
  assert.deepEqual([...schema.properties.gate.properties.stages.items.enum].sort(), [...STAGE_NAMES].sort());
  assert.deepEqual(schema.properties.gate.properties.subject.enum, [...SUBJECTS]);
  assert.deepEqual(schema.required, ['name', 'description', 'tools']);
  assert.deepEqual(Object.keys(schema.properties).sort(), [...AGENT_FIELDS].sort());
  assert.equal(schema.additionalProperties, false, 'an unknown field is refused in both readers');
});

test('an unknown field is a refusal, because a field nobody reads is a promise nobody keeps', () => {
  assert.throws(() => assertAgent({ name: 'a', description: 'b', tools: ['terminal'], model_temperature: 0.2 }), code('bad_manifest'));
});

test('a tool outside the vocabulary is refused by name', () => {
  assert.throws(
    () => assertAgent({ name: 'a', description: 'b', tools: ['terminal', 'telepathy'] }),
    (error) => code('bad_manifest')(error) && /telepathy/.test(error.detail),
  );
  assert.throws(
    () => assertAgent({ name: 'a', description: 'b', tools: ['terminal', Symbol('telepathy')] }),
    (error) => code('bad_manifest')(error) && /Symbol\(telepathy\)/.test(error.detail),
  );
  assert.throws(() => assertAgent({ name: 'a', description: 'b', tools: ['terminal', 'terminal'] }), code('bad_manifest'));
  assert.throws(() => assertAgent({ name: 'a', description: 'b', tools: [] }), code('bad_manifest'));
});

test('a name is a slug, and a description with an unclosed example is refused', () => {
  assert.throws(() => assertAgent({ name: 'Agent Test', description: 'b', tools: ['terminal'] }), code('bad_manifest'));
  assert.throws(() => assertAgent({ name: 'a', description: '<example>unclosed', tools: ['terminal'] }), code('bad_manifest'));
  assert.equal(assertAgent({ name: 'a', description: '<example>ok</example>', tools: ['terminal'] }).name, 'a');
});

test('the gate refuses a zero window and a repeated stage', () => {
  const base = { name: 'a', description: 'b', tools: ['terminal'] };
  assert.throws(
    () => assertAgent({ ...base, gate: { provider: 'x', subject: 'token', stages: ['ci/after'], budget: { limit: 5, window: '0s' } } }),
    code('bad_manifest'),
  );
  assert.throws(
    () => assertAgent({ ...base, gate: { provider: 'x', subject: 'token', stages: ['ci/after', 'ci/after'] } }),
    code('bad_manifest'),
  );
  assert.throws(() => windowMs('0s'), code('bad_manifest'));
});

test('the gate names a provider, a subject from the vocabulary, and stages from the nine', () => {
  assert.throws(
    () => assertAgent({ name: 'a', description: 'b', tools: ['terminal'], gate: { provider: 'x', subject: 'user', stages: ['request/during'] } }),
    code('bad_manifest'),
  );
  assert.throws(
    () => assertAgent({ name: 'a', description: 'b', tools: ['terminal'], permission_mode: Symbol('confirm_risky') }),
    (error) => code('bad_manifest')(error) && /Symbol\(confirm_risky\)/.test(error.detail),
  );
  assert.throws(
    () => assertAgent({ name: 'a', description: 'b', tools: ['terminal'], gate: { provider: 'x', subject: 'token', stages: ['request/later'] } }),
    (error) => code('bad_manifest')(error) && /request\/later/.test(error.detail),
  );
  assert.throws(
    () => assertAgent({ name: 'a', description: 'b', tools: ['terminal'], gate: { provider: 'x', subject: 'token', stages: [Symbol('request/later')] } }),
    (error) => code('bad_manifest')(error) && /Symbol\(request\/later\)/.test(error.detail),
  );
  assert.throws(
    () => assertAgent({ name: 'a', description: 'b', tools: ['terminal'], gate: { provider: 'x', subject: 'token', stages: ['ci/after'], budget: { limit: 0, window: '1h' } } }),
    code('bad_manifest'),
  );
  assert.throws(
    () => assertAgent({ name: 'a', description: 'b', tools: ['terminal'], gate: { provider: 'x', subject: 'token', stages: ['ci/after'], budget: { limit: 5, window: '1w' } } }),
    code('bad_manifest'),
  );
  assert.throws(
    () => assertAgent({ name: 'a', description: 'b', tools: ['terminal'], gate: { provider: 'x', subject: 'token', stages: ['ci/after'], budget: { limit: 5, window: '1h', burst: 9 } } }),
    code('bad_manifest'),
  );
});

test('a front matter key named __proto__ is a field the schema refuses, not a prototype', () => {
  const parsed = parseFrontMatter(definition('name: a\ntools:\n  - terminal\n__proto__:\n  polluted: true'));
  assert.equal(Object.getPrototypeOf(parsed.data), null);
  assert.ok(Object.prototype.hasOwnProperty.call(parsed.data, '__proto__'));
  assert.throws(() => assertAgent(parsed.data), code('bad_manifest'));
});

test('an inherited field is not a field the closed schema has to accept', () => {
  const inherited = Object.create({ name: 'a', description: 'b', tools: ['terminal'] });
  assert.throws(() => assertAgent(inherited), code('bad_manifest'));
  const gate = Object.create({ provider: 'github-rest', subject: 'token', stages: ['request/before'] });
  assert.throws(
    () => assertAgent({ name: 'a', description: 'b', tools: ['terminal'], gate }),
    code('bad_manifest'),
  );
});

test('a definition with no front matter, or one outside the YAML subset, is refused rather than guessed', () => {
  assert.throws(() => parseFrontMatter('# just prose\n'), code('bad_manifest'));
  assert.throws(() => parseFrontMatter(definition('name: a\ntags: [one, two]')), code('bad_manifest'));
  assert.throws(() => parseFrontMatter(definition('name: a\nnotes: |\n  block')), code('bad_manifest'));
  assert.throws(() => parseFrontMatter(definition('name: a\nname: b')), code('bad_manifest'));
});

test('a folded description keeps its sentences and the defaults fill in', () => {
  const parsed = parseFrontMatter(definition('name: agent-x\ndescription: >\n  First line\n  second line.\ntools:\n  - terminal'));
  assert.equal(parsed.data.description, 'First line second line.');
  const agent = assertAgent(parsed.data);
  assert.equal(agent.model, 'inherit');
  assert.equal(agent.permissionMode, 'confirm_risky');
  assert.equal(agent.color, null);
  assert.equal(agent.gate, null, 'a gate is optional; an agent without one is an agent without a budget');
});

test('the CLI validates a definition and exits 2 on a refusal', () => {
  const ok = spawnSync(process.execPath, ['bin/cli.mjs', 'agent', 'agents/pipestruct-gatekeeper.md'], { cwd: root, encoding: 'utf8' });
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(ok.stdout).name, 'pipestruct-gatekeeper');

  const bad = spawnSync(process.execPath, ['bin/cli.mjs', 'agent', 'README.md'], { cwd: root, encoding: 'utf8' });
  assert.equal(bad.status, 2);
  assert.equal(JSON.parse(bad.stderr).code, 'pipestruct_bad_manifest');
});

test('the CLI reads a directory of definitions and names the bad file', () => {
  const good = spawnSync(process.execPath, ['bin/cli.mjs', 'agents', 'agents'], { cwd: root, encoding: 'utf8' });
  assert.equal(good.status, 0);
  const report = JSON.parse(good.stdout);
  assert.equal(report.ok, true);
  assert.deepEqual(report.verdicts.map((verdict) => verdict.file), ['pipestruct-gatekeeper.md']);

  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-agents-'));
  writeFileSync(join(dir, 'pipestruct-gatekeeper.md'), readFileSync(join(root, 'agents/pipestruct-gatekeeper.md')));
  writeFileSync(join(dir, 'bad.md'), '---\nname: bad\ntools:\n  - telepathy\n---\n# bad\n');
  const mixed = spawnSync(process.execPath, ['bin/cli.mjs', 'agents', dir], { cwd: root, encoding: 'utf8' });
  assert.equal(mixed.status, 1, 'a finding is exit 1, a refusal is exit 2');
  const verdicts = JSON.parse(mixed.stdout).verdicts;
  assert.equal(verdicts.find((verdict) => verdict.file === 'bad.md').ok, false);
  assert.equal(verdicts.find((verdict) => verdict.file === 'pipestruct-gatekeeper.md').ok, true, 'one bad file does not hide the good ones');
});

test('a file whose name disagrees with its name field is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-name-'));
  const path = join(dir, 'wrong-file-name.md');
  writeFileSync(path, readFileSync(join(root, 'agents/pipestruct-gatekeeper.md')));
  assert.throws(() => agentFromFile(path), (error) => code('bad_manifest')(error) && /wrong-file-name/.test(error.detail));
});

test('windowMs reads the four units and refuses anything else', () => {
  assert.equal(windowMs('30s'), 30_000);
  assert.equal(windowMs('5m'), 300_000);
  assert.equal(windowMs('2h'), 7_200_000);
  assert.equal(windowMs('1d'), 86_400_000);
  assert.throws(() => windowMs('1w'), code('bad_manifest'));
  assert.throws(() => windowMs('soon'), code('bad_manifest'));
});

test('an agent definition that is not a regular file is refused, not read', () => {
  if (!existsSync('/dev/zero')) return;
  assert.throws(() => agentFromFile('/dev/zero'), code('bad_usage'));
});

test('a gate budget whose fields throw is a manifest refusal', () => {
  const budget = new Proxy({ limit: 10, window: '1h' }, {
    ownKeys() { throw new Error('boom'); },
  });
  assert.throws(
    () => assertAgent({
      name: 'a', description: 'b', tools: ['terminal'],
      gate: { provider: 'github-rest', subject: 'token', stages: ['request/before'], budget },
    }),
    code('bad_manifest'),
  );
});
