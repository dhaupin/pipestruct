import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const cli = join(root, 'bin', 'cli.mjs');
const pack = join(root, 'packs', 'public', 'pipe-write-coalesce');
const scratch = mkdtempSync(join(tmpdir(), 'pipestruct-exit-'));
const file = (name, body) => {
  const path = join(scratch, name);
  writeFileSync(path, body);
  return path;
};

const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

// The exit code is the contract a caller reads: 0 held, 1 finding, 2 refusal.
// A file the caller named that cannot be read, parsed, or written is a refusal
// with a registered code - never a stack trace out of node:fs, which would
// arrive as 1 and pass for "a finding" in a CI rule.
const refusals = [
  {
    what: 'an events file that is an object, not a list',
    args: ['run', '--pack', pack, '--events', file('object.json', '{"events":[]}')],
    code: 'pipestruct_bad_event',
  },
  {
    what: 'an events file that is not JSON',
    args: ['run', '--pack', pack, '--events', file('junk.json', 'not json')],
    code: 'pipestruct_bad_event',
  },
  {
    what: 'an events file that is not there',
    args: ['run', '--pack', pack, '--events', join(scratch, 'absent.json')],
    code: 'pipestruct_bad_event',
  },
  {
    what: 'a receipt of a trace that is not JSON',
    args: ['receipt', file('junk-trace.json', 'not json')],
    code: 'pipestruct_trace_missing',
  },
  {
    what: 'a receipt of a trace that is not there',
    args: ['receipt', join(scratch, 'absent-trace.json')],
    code: 'pipestruct_trace_missing',
  },
  {
    what: 'a replay of a trace that is not JSON',
    args: ['replay', '--trace', file('junk-replay.json', 'not json'), '--pack', pack],
    code: 'pipestruct_trace_missing',
  },
  {
    what: 'an audit of a trace that is not JSON',
    args: ['audit', '--trace', file('junk-audit.json', 'not json')],
    code: 'pipestruct_trace_missing',
  },
  {
    what: 'an audit of a trace that carries the marker and no entries',
    args: ['audit', '--trace', file('shape-audit.json', '{"schema":"trace: 1"}')],
    code: 'pipestruct_trace_missing',
  },
  {
    what: 'an audit of a trace whose entries are not objects',
    args: ['audit', '--trace', file('shape-entry.json', '{"schema":"trace: 1","entries":[null]}')],
    code: 'pipestruct_trace_missing',
  },
  {
    what: 'a receipt of a trace that carries the marker and no entries',
    args: ['receipt', file('shape-receipt.json', '{"schema":"trace: 1"}')],
    code: 'pipestruct_trace_missing',
  },
  {
    what: 'a replay of a trace that carries the marker and no entries',
    args: ['replay', '--trace', file('shape-replay.json', '{"schema":"trace: 1"}'), '--pack', pack],
    code: 'pipestruct_trace_missing',
  },
  {
    what: 'a packs directory that is not there',
    args: ['packs', join(scratch, 'absent-dir')],
    code: 'pipestruct_bad_manifest',
  },
  {
    what: 'an agent file that is not there',
    args: ['agent', join(scratch, 'absent.md')],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'an agents directory that is not there',
    args: ['agents', join(scratch, 'absent-agents')],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a trace path in a directory that is not there',
    args: ['run', '--pack', pack, '--events', file('empty.json', '[]'), '--trace', join(scratch, 'absent', 'trace.json')],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a trace path that is a directory',
    args: ['run', '--pack', pack, '--events', file('empty2.json', '[]'), '--trace', scratch],
    code: 'pipestruct_bad_usage',
  },
];

for (const { what, args, code } of refusals) {
  test(`a refusal, exit 2: ${what}`, () => {
    const result = run(...args);
    assert.equal(result.status, 2, `expected exit 2, got ${result.status}: ${result.stderr}`);
    const body = JSON.parse(result.stderr);
    assert.equal(body.ok, false);
    assert.equal(body.code, code);
    assert.match(body.detail, /\S/, 'a refusal names the file it could not use');
    assert.doesNotMatch(result.stderr, /^\s+at /m, 'a refusal is not a stack trace');
  });
}

test('a refusal never exits 70, because 70 is reserved for an engine error', () => {
  const result = run('run', '--pack', pack, '--events', join(scratch, 'absent.json'));
  assert.notEqual(result.status, 70);
});

test('the usage line names all four exit codes', () => {
  const result = run('--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /0 held, 1 finding, 2 refusal, 70 an engine error/);
});

test('a run that decides nothing still exits 0 with a trace on disk', () => {
  const trace = join(scratch, 'trace.json');
  const result = run('run', '--pack', pack, '--events', file('ok.json', '[]'), '--trace', trace);
  assert.equal(result.status, 0, result.stderr);
  const body = JSON.parse(result.stdout);
  assert.equal(body.ok, true);
  assert.deepEqual(JSON.parse(readFileSync(trace, 'utf8')).entries, []);
});

// The flags an npm binary is expected to answer. `pipestruct version` was the
// only spelling, so `--version` and `-v` came back as unknown verbs, which is
// the first thing a new installer runs.
test('version answers to the verb and to the flags npm taught everyone', () => {
  const expected = JSON.parse(run('version').stdout);
  for (const flag of ['--version', '-v', '-V']) {
    const result = run(flag);
    assert.equal(result.status, 0, `${flag}: ${result.stderr}`);
    assert.deepEqual(JSON.parse(result.stdout), expected, `${flag} must answer like the verb`);
  }
});

// A registry built by one CLI process dies with it, so `provision` then
// `revoke` could never name the same instance. The durable instance is the
// traveler document; the registry API remains for in-process callers.
test('the stateless registry helpers are not CLI verbs', () => {
  for (const verb of ['provision', 'revoke']) {
    const result = run(verb);
    assert.equal(result.status, 2, `${verb}: ${result.stderr}`);
    assert.equal(JSON.parse(result.stderr).code, 'pipestruct_unknown_verb');
  }
});
