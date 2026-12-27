import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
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
  {
    what: 'a run with no --pack or --events',
    args: ['run'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a run with no --events',
    args: ['run', '--pack', pack],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a run with no --pack',
    args: ['run', '--events', file('empty3.json', '[]')],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a replay with no trace or pack',
    args: ['replay'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a replay with a trace and no pack',
    args: ['replay', '--trace', file('empty-trace.json', '{"schema":"trace: 1","entries":[]}')],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'an audit with no trace',
    args: ['audit'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a packs listing with no directory',
    args: ['packs'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a lint with no directory',
    args: ['lint'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a stage with no lifecycle or phase',
    args: ['stage'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a stage with a lifecycle and no phase',
    args: ['stage', 'ci'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'an agent with a flag and no value',
    args: ['agent', '--dir'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a packs listing with a flag and no value',
    args: ['packs', '--dir'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a lint with a flag and no value',
    args: ['lint', '--dir'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a receipt with a flag and no value',
    args: ['receipt', '--file'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a fanout with a flag and no value',
    args: ['fanout', '--action'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a run with a pack flag and no value',
    args: ['run', '--pack', '--events', file('empty4.json', '[]')],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a run with an events flag and no value',
    args: ['run', '--pack', pack, '--events'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a run with a ledger flag and no value',
    args: ['run', '--pack', pack, '--events', file('empty5.json', '[]'), '--ledger'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a run with a traveler flag and no value',
    args: ['run', '--pack', pack, '--events', file('empty6.json', '[]'), '--traveler'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a run with a trace flag and no value',
    args: ['run', '--pack', pack, '--events', file('empty7.json', '[]'), '--trace'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a run with a tier flag and no value',
    args: ['run', '--pack', pack, '--events', file('empty8.json', '[]'), '--tier'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a run with a rendering flag and no value',
    args: ['run', '--pack', pack, '--events', file('empty9.json', '[]'), '--rendering'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a run with a budget flag and no value',
    args: ['run', '--pack', pack, '--events', file('empty10.json', '[]'), '--budget'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a replay with a trace flag and no value',
    args: ['replay', '--trace', '--pack', pack],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'an audit with a trace flag and no value',
    args: ['audit', '--trace'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a receipt with a pack flag and no value',
    args: ['receipt', file('empty-trace2.json', '{"schema":"trace: 1","entries":[]}'), '--pack'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a receipt with a by flag and no value',
    args: ['receipt', file('empty-trace3.json', '{"schema":"trace: 1","entries":[]}'), '--by'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a receipt with a location flag and no value',
    args: ['receipt', file('empty-trace4.json', '{"schema":"trace: 1","entries":[]}'), '--location'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a receipt with an out flag and no value',
    args: ['receipt', file('empty-trace5.json', '{"schema":"trace: 1","entries":[]}'), '--out'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a fanout with a by flag and no value',
    args: ['fanout', '--action', 'x', file('empty-trace6.json', '{"schema":"trace: 1","entries":[]}'), '--by'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a fanout with a location flag and no value',
    args: ['fanout', '--action', 'x', file('empty-trace7.json', '{"schema":"trace: 1","entries":[]}'), '--location'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a fanout with an out flag and no value',
    args: ['fanout', '--action', 'x', file('empty-trace8.json', '{"schema":"trace: 1","entries":[]}'), '--out'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a core with a flag and no value',
    args: ['core', '--dir'],
    code: 'pipestruct_bad_usage',
  },
  {
    what: 'a layers with a flag and no value',
    args: ['layers', '--dir'],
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

test('a trace path that is not a regular file is refused before the run', (t) => {
  const fifo = join(scratch, 'trace.fifo');
  const made = spawnSync('mkfifo', [fifo]);
  if (made.status !== 0) {
    t.skip('mkfifo is not available');
    return;
  }
  const result = run('run', '--pack', pack, '--events', file('empty-fifo.json', '[]'), '--trace', fifo);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /pipestruct_bad_usage/);
  assert.match(result.stderr, /not a regular file/);
});

test('a trace path that is a symlink is refused before the run', (t) => {
  const target = file('trace-target.json', 'keep me');
  const link = join(scratch, 'trace-link.json');
  try {
    symlinkSync(target, link);
  } catch {
    t.skip('symlinks are not available');
    return;
  }
  const result = run('run', '--pack', pack, '--events', file('empty-link.json', '[]'), '--trace', link);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /pipestruct_bad_usage/);
  assert.match(result.stderr, /not a regular file/);
  assert.equal(readFileSync(target, 'utf8'), 'keep me', 'the link target was not touched');
});

test('a trace path that is a dangling symlink is refused before the run', (t) => {
  const link = join(scratch, 'trace-dangling.json');
  try {
    symlinkSync(join(scratch, 'trace-absent-target.json'), link);
  } catch {
    t.skip('symlinks are not available');
    return;
  }
  const result = run('run', '--pack', pack, '--events', file('empty-dangling.json', '[]'), '--trace', link);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /pipestruct_bad_usage/);
  assert.match(result.stderr, /not a regular file/);
});

test('a numeric filename is a path, not a budget', () => {
  const trace = file('12345', JSON.stringify({ schema: 'trace: 1', pipe: 'p', tier: 'private', entries: [] }));
  const result = spawnSync(process.execPath, [cli, 'receipt', '12345'], { cwd: scratch, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /"verb": "receipt"/);
});
