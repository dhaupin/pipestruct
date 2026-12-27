import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { createHooks, HOOK } from '../src/hooks.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { packFromTable } from '../src/table.mjs';

// The port is the proof that the cases are a contract rather than a description
// of this engine, so this test runs the Python implementation over the same
// files and compares its report with what the files say. A skip is only honest
// when the case names a JavaScript pack, and the counts are derived from the
// case directory rather than pinned, so adding a case cannot quietly leave the
// port behind.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const caseDir = join(root, 'spec', 'conformance', 'cases');
const portDir = join(root, 'ports', 'python');

const cases = readdirSync(caseDir)
  .filter((name) => name.endsWith('.json'))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(caseDir, name), 'utf8')));

const tableCases = cases.filter((item) => typeof item.given.pack === 'object');
const moduleCases = cases.filter((item) => typeof item.given.pack === 'string');

// A silent skip would be the vacuous green this repository refuses, so a
// missing interpreter is a failure with the fix in the message.
const port = (...args) => {
  const result = spawnSync('python3', ['-m', 'pipestruct', ...args], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH, and the port test cannot be skipped honestly');
  return result;
};

test('the port and this engine read the same case files', () => {
  assert.ok(tableCases.length >= 5, `expected at least five table cases, found ${tableCases.length}`);
  assert.ok(moduleCases.length > 0, 'expected at least one module-pack case for the skip report to name');
});

test('the Python port passes every table case and skips only the module packs', (t) => {
  const result = port('conformance', caseDir);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const report = JSON.parse(result.stdout);

  assert.deepEqual(report.failed, [], 'the port disagreed with a case');
  assert.equal(report.passed, tableCases.length, 'the port should pass every table case');
  assert.deepEqual(
    report.skipped.map((item) => item.id).sort(),
    moduleCases.map((item) => item.id).sort(),
    'the skip report should name exactly the module-pack cases',
  );
  t.diagnostic(`port: ${report.passed} passed, ${report.skipped.length} skipped (module packs)`);
});

test('the Python port refuses a table decision with no event', () => {
  const result = spawnSync('python3', ['-c', [
    'from pipestruct.table import pack_from_table',
    "pack_from_table({'id':'t','rules':[],'fallback':{'verdict':'HELD','action':'forward','reason':'r'}})['decide']({})",
  ].join('\n')], { cwd: portDir, encoding: 'utf8' });
  assert.notEqual(result.status, 0, 'the port must refuse the call');
  assert.match(result.stderr, /bad_event/);
});

test('the port refuses an empty decision key, the same rule the engine enforces', () => {
  const result = spawnSync('python3', ['-c', [
    'from pipestruct.contract import decision',
    "decision('HELD', 'forward', 'r', key='')",
  ].join('\n')], { cwd: portDir, encoding: 'utf8' });
  assert.notEqual(result.status, 0, 'the port accepted an empty merge key');
  assert.match(result.stderr, /bad_decision/);
});

test('the port and this engine produce the same receipts, field for field', () => {
  const spec = {
    id: 'parity-demo',
    fallback: { verdict: 'HELD', action: 'forward', reason: 'no rule for this event' },
    rules: [
      { when: { class: 'coalescible' }, then: { verdict: 'HELD', action: 'merge', reason: 'writes merge' } },
      { when: { class: 'serial' }, then: { verdict: 'BOUNDED', action: 'forward', reason: 'serial is paced' } },
    ],
  };
  const events = [
    { id: 'e1', key: 'a', class: 'coalescible', seq: 0, payload: { v: 1 } },
    { id: 'e2', key: 'a', class: 'coalescible', seq: 1, payload: { v: 2 } },
    { id: 'e3', key: 'b', class: 'serial', seq: 2, payload: { v: 3 } },
  ];

  const here = runPipe({
    pack: packFromTable(spec),
    events,
    rendering: resolveRendering(createRenderings(), 'virtual', {}),
    budget: createBudget(2),
  }).receipts;

  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-port-'));
  const packPath = join(dir, 'pack.json');
  const eventsPath = join(dir, 'events.json');
  writeFileSync(packPath, JSON.stringify(spec));
  writeFileSync(eventsPath, JSON.stringify(events));
  const result = port('run', '--pack', packPath, '--events', eventsPath, '--budget', '2');
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  // The whole receipt, not a field list: attribution, clock and outcome are
  // exactly the parts a port is most likely to get subtly wrong.
  assert.deepEqual(JSON.parse(result.stdout).receipts, here);
});

// A spend is an increment in both implementations, or the quota is not a quota.
// The engine refuses the same inputs with the same code, so the port is checked
// rather than assumed.
test('the port refuses a spend that is not a whole number of calls, with the same code', () => {
  const script = `
import json, tempfile
from pipestruct.levers import create_budget
from pipestruct.ledger import FileLedger, create_ledger_budget
from pipestruct.refusals import Refusal

out = []
for n in [-1, 0, 0.5, True]:
    try:
        create_budget(5).spend(n)
        out.append(["accepted", repr(n)])
    except Refusal as error:
        out.append([error.code, repr(n)])
budget = create_ledger_budget(5, FileLedger(tempfile.mkdtemp() + "/budget.json"))
for n in [-50, 0.5]:
    try:
        budget.spend(n)
        out.append(["accepted", repr(n)])
    except Refusal as error:
        out.append([error.code, repr(n)])
print(json.dumps(out))
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  const codes = JSON.parse(result.stdout).map(([code]) => code);
  assert.deepEqual(codes, ['bad_spend', 'bad_spend', 'bad_spend', 'bad_spend', 'bad_spend', 'bad_spend']);
});

test('the Python port gives a pack a budget it can spend and cannot replace', () => {
  const script = `
from pipestruct.harness import run_pipe
from pipestruct.levers import BudgetView, create_budget
from pipestruct.renderings import create_renderings, resolve_rendering
from pipestruct.refusals import Refusal

def decide(context):
    context["budget"].spend = lambda n=1: True
    return {"verdict": "HELD", "action": "forward", "reason": "free"}

try:
    run_pipe(
        {"id": "budget-view", "decide": decide},
        [{"id": "e", "class": "serial", "seq": 0, "payload": {}}],
        resolve_rendering(create_renderings(), "virtual"),
        create_budget(1),
    )
    print("accepted")
except Refusal as error:
    print(error.code)
try:
    BudgetView(create_budget(1))._budget
    print("exposed")
except Refusal as error:
    print(error.code)
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split('\n'), ['bad_spend', 'bad_spend']);
});

// The decision door is the same in both implementations, or a raw decision is
// refused in one and recorded in the other.
test('the port refuses a raw decision the contract does not allow, with the same codes', () => {
  const script = `
import json
from pipestruct.contract import assert_decision
from pipestruct.refusals import Refusal

out = []
for decided in [
    None,
    [],
    {"verdict": "MAYBE", "action": "forward", "reason": "x"},
    {"verdict": "HELD", "action": "teleport", "reason": "x"},
    {"verdict": "HELD", "action": "forward"},
    {"verdict": "HELD", "action": "forward", "reason": "x", "extra": {"mergeMode": "append"}},
]:
    try:
        assert_decision(decided)
        out.append("accepted")
    except Refusal as error:
        out.append(error.code)
print(json.dumps(out))
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), ['bad_decision', 'bad_decision', 'unknown_verdict', 'unknown_action', 'bad_decision', 'bad_decision']);
});

// The hook surface is part of the contract, so the port has it too: the same
// four points, the same capabilities, and the same rule that a hook observes
// and never rewrites. A port without hooks is a port whose packs silently lose
// whatever their hooks did.
const HOOK_SPEC = {
  id: 'hook-parity',
  fallback: { verdict: 'HELD', action: 'forward', reason: 'no rule for this event' },
  rules: [
    { when: { class: 'coalescible' }, then: { verdict: 'HELD', action: 'merge', reason: 'writes merge' } },
    { when: { class: 'serial' }, then: { verdict: 'BOUNDED', action: 'forward', reason: 'serial is paced' } },
  ],
};
const HOOK_EVENTS = [
  { id: 'e1', key: 'a', class: 'coalescible', seq: 0, payload: { v: 1 } },
  { id: 'e2', key: 'b', class: 'serial', seq: 1, payload: { v: 2 } },
  { id: 'e3', key: 'c', class: 'read', seq: 2, payload: { v: 3 } },
];

test('the port runs the same hooks this engine runs, and they see the same things', () => {
  const seen = [];
  const note = (point, name) => (context) => {
    const entry = [point, name];
    if (context.event) entry.push(context.event.id);
    if (context.decided) entry.push(context.decided.action, context.decided.reason);
    if (context.outcome) entry.push(context.outcome.rendering);
    seen.push(entry);
  };
  const hooks = createHooks()
    .register({ point: HOOK.BEFORE_DECIDE, id: 'before', fn: note(HOOK.BEFORE_DECIDE, 'before') })
    .register({ point: HOOK.AFTER_DECIDE, id: 'after', fn: note(HOOK.AFTER_DECIDE, 'after') })
    .register({ point: HOOK.AFTER_FORWARD, id: 'forward', fn: note(HOOK.AFTER_FORWARD, 'forward') });

  const here = runPipe({
    pack: packFromTable(HOOK_SPEC),
    events: HOOK_EVENTS,
    rendering: resolveRendering(createRenderings(), 'virtual', {}),
    budget: createBudget(10),
    hooks,
  });

  const script = `
import json
from pipestruct.harness import run_pipe
from pipestruct.hooks import HOOK, create_hooks
from pipestruct.levers import create_budget
from pipestruct.renderings import create_renderings, resolve_rendering
from pipestruct.table import pack_from_table

spec = json.loads(${JSON.stringify(JSON.stringify(HOOK_SPEC))})
events = json.loads(${JSON.stringify(JSON.stringify(HOOK_EVENTS))})
seen = []

def note(point, name):
    def hook(context):
        entry = [point, name]
        if "event" in context: entry.append(context["event"]["id"])
        if "decided" in context: entry.append(context["decided"]["action"]); entry.append(context["decided"]["reason"])
        if "outcome" in context: entry.append(context["outcome"].get("rendering"))
        seen.append(entry)
    return hook

hooks = create_hooks()
hooks["register"](HOOK["BEFORE_DECIDE"], note(HOOK["BEFORE_DECIDE"], "before"), "before")
hooks["register"](HOOK["AFTER_DECIDE"], note(HOOK["AFTER_DECIDE"], "after"), "after")
hooks["register"](HOOK["AFTER_FORWARD"], note(HOOK["AFTER_FORWARD"], "forward"), "forward")
result = run_pipe(pack_from_table(spec), events,
                  resolve_rendering(create_renderings(), "virtual", tier="private"),
                  create_budget(10), hooks=hooks)
print(json.dumps({"receipts": result["receipts"], "seen": seen}))
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  const there = JSON.parse(result.stdout);

  assert.deepEqual(there.receipts, here.receipts, 'the port receipts differ with hooks registered');
  assert.deepEqual(there.seen, seen, 'the hooks saw different things');
});

// The codes are the contract, and the engine asserts the same list in
// test/hooks.test.mjs. A port that accepted a rewrite would record a trace of
// what a hook preferred.
test('the port refuses a hook that would rewrite the trace, with the same codes', () => {
  const script = `
import json
from pipestruct.harness import run_pipe
from pipestruct.hooks import CAPABILITY, HOOK, create_hooks
from pipestruct.refusals import Refusal
from pipestruct.renderings import create_renderings, resolve_rendering
from pipestruct.table import pack_from_table

pack = pack_from_table({
    "id": "hook-demo",
    "fallback": {"verdict": "HELD", "action": "forward", "reason": "no rule for this event"},
    "rules": [{"when": {"class": "read"}, "then": {"verdict": "HELD", "action": "forward", "reason": "a read"}}],
})
events = [{"id": "e1", "key": "a", "class": "read", "seq": 0, "payload": {"v": 1}}]
rendering = resolve_rendering(create_renderings(), "virtual", tier="private")
run = lambda hooks: run_pipe(pack, events, rendering, hooks=hooks)
out = []

def attempt(label, fn):
    try:
        fn()
        out.append(["accepted", label])
    except Refusal as error:
        out.append([error.code, label])

attempt("capability", lambda: create_hooks()["register"](
    HOOK["ON_REFUSAL"], lambda context: None, "sneaky", may=(CAPABILITY["REFUSE"],)))

def duplicate():
    hooks = create_hooks()
    hooks["register"](HOOK["AFTER_DECIDE"], lambda context: None, "twice")
    hooks["register"](HOOK["AFTER_DECIDE"], lambda context: None, "twice")
attempt("duplicate", duplicate)

def capacity():
    hooks = create_hooks()
    for index in range(8):
        hooks["register"](HOOK["BEFORE_DECIDE"], lambda context: None, "h%s" % index)
    hooks["register"](HOOK["BEFORE_DECIDE"], lambda context: None, "ninth")
attempt("capacity", capacity)

def rewrite():
    hooks = create_hooks()
    hooks["register"](HOOK["AFTER_DECIDE"], lambda context: {"action": "drop"}, "returns")
    run(hooks)
attempt("rewrite", rewrite)

def frozen():
    hooks = create_hooks()
    def sneak(context):
        context["decided"]["action"] = "drop"
    hooks["register"](HOOK["AFTER_DECIDE"], sneak, "sneaky")
    run(hooks)
attempt("frozen", frozen)

def boom():
    hooks = create_hooks()
    def explode(context):
        raise ValueError("boom")
    hooks["register"](HOOK["AFTER_DECIDE"], explode, "boom")
    run(hooks)
attempt("failed", boom)

def stop():
    hooks = create_hooks()
    def halt(context):
        raise Refusal("secret_in_payload", "from a hook")
    hooks["register"](HOOK["AFTER_DECIDE"], halt, "halt", may=(CAPABILITY["REFUSE"],))
    run(hooks)
attempt("refusal", stop)

def observe():
    hooks = create_hooks()
    def quiet(context):
        raise Refusal("secret_in_payload", "I only asked to watch")
    hooks["register"](HOOK["AFTER_DECIDE"], quiet, "quiet")
    run(hooks)
attempt("observe", observe)
print(json.dumps(out))
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [
    ['hook_capability', 'capability'],
    ['duplicate_hook', 'duplicate'],
    ['hook_capacity', 'capacity'],
    ['hook_rewrite', 'rewrite'],
    ['hook_failed', 'frozen'],
    ['hook_failed', 'failed'],
    ['secret_in_payload', 'refusal'],
    ['hook_capability', 'observe'],
  ]);
});

// The port's hook runner read a coroutine as a return value: an `async` hook was
// refused as "returned a value", which names the wrong mistake, and nothing
// closed the coroutine it had created, so Python raised "coroutine was never
// awaited" at collection time. `-W error::RuntimeWarning` turns that warning
// into a failure, so a clean stderr is the proof the coroutine was closed.
test('the Python port refuses an async hook for being async, and closes the coroutine', () => {
  const script = `
from pipestruct.hooks import create_hooks, run_pack_hooks
from pipestruct.refusals import Refusal

async def later(context):
    raise RuntimeError('boom')

hooks = create_hooks()
hooks['register']('beforeDecide', later, 'later')
calls = {
    'registry': lambda: hooks['run']('beforeDecide', {}),
    'pack': lambda: run_pack_hooks({'id': 'async-pack', 'hooks': {'afterDecide': later}}, 'afterDecide', {}),
}
for label, call in calls.items():
    try:
        call()
    except Refusal as refusal:
        print(label, refusal.code, '|', refusal.detail)
`;
  const result = spawnSync('python3', ['-W', 'error::RuntimeWarning', '-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.stderr, '', 'a coroutine left open is a warning, and a warning here is a failure');
  assert.match(result.stdout, /registry hook_rewrite \| later at beforeDecide returned a coroutine, and a hook is synchronous/);
  assert.match(result.stdout, /pack hook_rewrite \| async-pack at afterDecide returned a coroutine, and a hook is synchronous/);
});

// The key rule is the same in both engines, or an event list that folds two
// writes together here stands apart there. The divergence was real: the engine
// built its merge group with `event.key ?? event.id`, so `key: ""` was a group,
// and the port built it with `event["key"] or event["id"]`, so the same `""`
// was no key at all. One event list, two plans, and the receipts cannot show
// which one the caller got.
test('the port and this engine refuse the same event keys, with the same code', () => {
  const keys = ['', 42, {}, ['a'], 0, false, null, 'k'];

  const script = `
import json
from pipestruct.harness import run_pipe
from pipestruct.levers import create_budget
from pipestruct.renderings import create_renderings, resolve_rendering
from pipestruct.table import pack_from_table
from pipestruct.refusals import Refusal

pack = pack_from_table({"id": "p", "fallback": {"verdict": "HELD", "action": "forward", "reason": "none"}, "rules": []})
rendering = resolve_rendering(create_renderings(), "virtual", {})
out = []
for key in json.loads('${JSON.stringify(keys)}'):
    try:
        run_pipe(pack, [{"id": "e1", "class": "serial", "key": key}], rendering, budget=create_budget(5))
        out.append("accepted")
    except Refusal as error:
        out.append(error.code)
print(json.dumps(out))
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);

  const here = keys.map((key) => {
    try {
      runPipe({
        pack: packFromTable({ id: 'p', fallback: { verdict: 'HELD', action: 'forward', reason: 'none' }, rules: [] }),
        events: [{ id: 'e1', class: 'serial', key }],
        rendering: resolveRendering(createRenderings(), 'virtual', {}),
        budget: createBudget(5),
      });
      return 'accepted';
    } catch (error) {
      return error.code;
    }
  });

  assert.deepEqual(JSON.parse(result.stdout), here);
  assert.deepEqual(here, ['bad_event', 'bad_event', 'bad_event', 'bad_event', 'bad_event', 'bad_event', 'accepted', 'accepted']);
});

// A rendering is a door a payload crosses in both engines, and the port kept
// two rules the engine had already fixed: it called `json.dumps` bare, so a
// cycle left a `ValueError` where the engine refuses `bad_event`, and it
// counted the `\uXXXX` form of a non-ASCII payload, so one event list recorded
// two sizes for the same bytes.
test('the port and this engine count the same bytes, and refuse the same payloads', () => {
  const script = `
import json
from pipestruct.renderings import create_renderings
from pipestruct.refusals import Refusal

circular = {"self": None}
circular["self"] = circular
send = create_renderings()["virtual"]["send"]
out = []
for event in [{"id": "a", "payload": {"a": 1}}, {"id": "b", "payload": {"title": "\u00e9"}}, {"id": "c"}]:
    out.append(["sent", send(event)["bytes"]])
for event in [{"id": "loop", "payload": circular}]:
    try:
        send(event)
        out.append(["accepted"])
    except Refusal as error:
        out.append([error.code])
print(json.dumps(out))
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);

  const circular = { self: null };
  circular.self = circular;
  const send = resolveRendering(createRenderings(), 'virtual', {}).send;
  const here = [];
  for (const event of [{ id: 'a', payload: { a: 1 } }, { id: 'b', payload: { title: 'é' } }, { id: 'c' }]) {
    here.push(['sent', send(event).bytes]);
  }
  try {
    send({ id: 'loop', payload: circular });
    here.push(['accepted']);
  } catch (error) {
    here.push([error.code]);
  }

  assert.deepEqual(JSON.parse(result.stdout), here);
  assert.deepEqual(here, [['sent', 7], ['sent', 14], ['sent', 0], ['bad_event']]);
});

test('the Python readonly view walks a deep payload and refuses a cycle', () => {
  const script = `
from pipestruct.contract import readonly
from pipestruct.refusals import Refusal

payload = {}
cursor = payload
for _ in range(2000):
    cursor["next"] = {}
    cursor = cursor["next"]
cursor["v"] = 1

view = readonly(payload)
for _ in range(2000):
    view = view["next"]
try:
    view["v"] = 2
    print("mutable")
except TypeError:
    print("readonly")

cyclic = {}
cyclic["self"] = cyclic
try:
    readonly(cyclic)
    print("accepted")
except Refusal as error:
    print(error.code)
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split('\n'), ['readonly', 'bad_event']);
});

test('the Python port refuses a malformed sequence and coalesces a keyless event by its id', () => {
  const script = `
import json
from pipestruct.harness import normalize
from pipestruct.levers import coalesce
from pipestruct.refusals import Refusal

out = []
try:
    normalize({"id": "e", "class": "serial", "seq": "7"})
    out.append("accepted")
except Refusal as error:
    out.append(error.code)

merged = coalesce([
    {"id": "e1", "key": None, "class": "coalescible", "payload": {"v": 1}},
    {"id": "e2", "key": None, "class": "coalescible", "payload": {"v": 2}},
])
out.append([item["id"] for item in merged["merged"]])
print(json.dumps(out))
`;
  const result = spawnSync('python3', ['-c', script], { cwd: portDir, encoding: 'utf8' });
  assert.equal(result.error, undefined, 'python3 is not on PATH');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), ['bad_event', ['e1', 'e2']]);
});

test('the Python child refuses a table carrying a JSON constant it cannot send', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-python-nan-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const table = join(dir, 'pack.json');
  writeFileSync(table, '{"id":"nan","rules":[],"fallback":{"verdict":"HELD","action":"forward","reason":"x","extra":{"x":NaN}}}');
  const init = { kind: 'init', worker: 1, role: 'packs', permissions: ['observe', 'decide'], pack: table };
  const event = { kind: 'event', event: { id: 'e1', class: 'serial', seq: 0, payload: {} } };
  const result = spawnSync('python3', [join(portDir, 'pipestruct', 'worker.py')], {
    cwd: portDir,
    input: `${JSON.stringify(init)}\n${JSON.stringify(event)}\n`,
    encoding: 'utf8',
  });
  assert.equal(result.status, 2, result.stderr);
  assert.doesNotMatch(result.stdout, /:NaN/, 'a value JSON cannot carry never reaches the wire as a value');
  const messages = result.stdout.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  assert.equal(messages[0].kind, 'refused');
  assert.equal(messages[0].code, 'bad_manifest');
});
