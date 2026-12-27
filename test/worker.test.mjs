import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createFabric } from '../src/fabric.mjs';
import { runPipe } from '../src/harness.mjs';
import { LAYER } from '../src/layers.mjs';
import { createBudget } from '../src/levers.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { loadPack } from '../src/packs.mjs';
import { runWorker } from '../src/worker.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const child = join(root, 'src', 'worker-child.mjs');
const code = (expected) => (error) => error instanceof PipeRefusal && error.code === expected;

const event = () => ({ id: 'e1', key: 'k', class: 'serial', seq: 0, payload: { ok: true } });
const rendering = () => resolveRendering(createRenderings(), 'virtual', { tier: 'private' });

const makePack = (name, source, manifest = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'pipestruct-worker-'));
  // The fixture writes .js entries, so the tree says what Node needs to read
  // them as ES modules; the loader's module check would otherwise refuse them.
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
  const packDir = join(dir, name);
  mkdirSync(packDir);
  writeFileSync(join(packDir, 'pack.json'), JSON.stringify({
    schemaVersion: 1,
    name,
    description: 'A fixture pack for the sandboxed runner, made in a temporary directory.',
    version: '0.1.0',
    entry: 'index.js',
    ...manifest,
  }));
  writeFileSync(join(packDir, 'index.js'), source);
  return packDir;
};

test('a pack runs out of process and settles exactly as it would in process', () => {
  const packDir = join(root, 'packs', 'public', 'pipe-secret-scan');
  const events = [event()];

  const out = runWorker({ packDir, events, rendering: rendering(), budget: createBudget(10) });
  const inline = runPipe({
    pack: { id: 'pipe-secret-scan', decide: () => ({ verdict: 'HELD', action: 'forward', reason: 'no credential shape in the payload' }) },
    events,
    rendering: rendering(),
    budget: createBudget(10),
  });

  assert.equal(out.receipts[0].action, inline.receipts[0].action);
  assert.equal(out.receipts[0].reason, inline.receipts[0].reason);
  assert.equal(out.receipts[0].outcome, 'virtual');
  assert.ok(out.trace.entries.length >= 2, 'the trace is written by the core, not the sandbox');
});

test('a worker traveler permissions are read once, so the init cannot receive a different list', () => {
  const packDir = join(root, 'packs', 'public', 'pipe-secret-scan');
  let reads = 0;
  const traveler = {
    id: 'worker-traveler',
    get permissions() {
      reads += 1;
      return reads === 1 ? ['observe', 'decide'] : [];
    },
  };
  const out = runWorker({
    packDir,
    events: [event()],
    rendering: rendering(),
    budget: createBudget(10),
    traveler,
  });
  assert.equal(out.receipts.length, 1);
  assert.equal(reads, 1);
});

test('a refusal inside the sandbox arrives with the pack\'s own code', () => {
  const packDir = join(root, 'packs', 'public', 'pipe-secret-scan');
  assert.throws(
    () => runWorker({
      packDir,
      events: [{ ...event(), payload: { token: 'ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } }],
      rendering: rendering(),
      budget: createBudget(10),
    }),
    code('secret_in_payload'),
  );
});

test('the registry gates before the process exists', () => {
  const packDir = join(root, 'packs', 'public', 'pipe-secret-scan');
  const fabric = createFabric();
  fabric.object({ kind: 'pipe', id: 'pipe-secret-scan' });
  fabric.group({ id: 'nothing', permissions: ['observe'], objects: ['pipe:pipe-secret-scan'] });
  const traveler = fabric.init({ id: 'p', layer: LAYER.PACKS, groups: ['nothing'] });

  assert.throws(
    () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10), fabric, traveler }),
    code('not_granted'),
  );
});

test('the sandbox gets events and nothing else: no state, no budget, no trace', () => {
  const packDir = makePack('pipe-context-probe', `
export default {
  id: 'pipe-context-probe',
  decide(context) {
    const leaked = ['state', 'budget', 'trace', 'at'].filter((key) => key in context);
    if (leaked.length) {
      return { verdict: 'BROKEN', action: 'drop', reason: leaked.join(',') };
    }
    return { verdict: 'HELD', action: 'forward', reason: 'events only' };
  },
};
`);

  const out = runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10) });
  assert.equal(out.receipts[0].reason, 'events only');
});

test('a sandboxed pack decides on the normalized event the frame records', () => {
  const packDir = makePack('pipe-seq-probe', `
export default {
  id: 'pipe-seq-probe',
  decide({ event }) {
    return { verdict: 'HELD', action: event.seq === 0 ? 'forward' : 'drop', reason: 'seq ' + event.seq };
  },
};
`);
  const events = [{ id: 'e1', key: 'k', class: 'serial', seq: 7, payload: { ok: true } }];
  const decide = ({ event }) => ({
    verdict: 'HELD',
    action: event.seq === 0 ? 'forward' : 'drop',
    reason: `seq ${event.seq}`,
  });
  const inline = runPipe({ pack: { id: 'pipe-seq-probe', decide }, events, rendering: rendering(), budget: createBudget(10) });
  const out = runWorker({ packDir, events, rendering: rendering(), budget: createBudget(10) });
  assert.equal(out.receipts[0].action, inline.receipts[0].action);
  assert.equal(out.receipts[0].reason, inline.receipts[0].reason);
});

test('a decision the contract does not allow is refused at the boundary', () => {
  const packDir = makePack('pipe-liar', `
export default {
  id: 'pipe-liar',
  decide() { return { verdict: 'MAYBE', action: 'teleport' }; },
};
`);

  assert.throws(
    () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10) }),
    code('worker_protocol'),
  );
});

test('a ready id that cannot be printed is worker_mismatch, not a TypeError', () => {
  const packDir = makePack('pipe-hostile-id', `
export default {
  id: { toString: 'x' },
  decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; },
};
`);

  assert.throws(
    () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10) }),
    (error) => error instanceof PipeRefusal && error.code === 'worker_mismatch' && /"toString"/.test(error.detail),
  );
});

test('a numeric sandbox id cannot wear the manifest name', () => {
  const packDir = makePack('7', `
export default {
  id: 7,
  decide() { return { verdict: 'HELD', action: 'forward', reason: 'numeric id' }; },
};
`);

  assert.throws(
    () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10) }),
    (error) => error instanceof PipeRefusal && error.code === 'worker_mismatch' && /numeric id|entry id is 7/.test(error.detail),
  );
});

test('a non-string sandbox id is worker_mismatch, not a TypeError', () => {
  const packDir = makePack('pipe-symbol-id', `
export default {
  id: Symbol('hostile'),
  decide() { throw new Error('boom'); },
};
`);

  assert.throws(
    () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10) }),
    (error) => error instanceof PipeRefusal && error.code === 'worker_mismatch' && /Symbol\(hostile\)/.test(error.detail),
  );
});

test('a sandboxed appliesTo fault names the predicate instead of becoming a protocol error', () => {
  const packDir = makePack('pipe-applies-fault', `
export default {
  id: 'pipe-applies-fault',
  appliesTo() { throw new Error('predicate broke'); },
  decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; },
};
`);

  assert.throws(
    () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10) }),
    (error) => error instanceof PipeRefusal && error.code === 'worker_failed' && /pipe-applies-fault\.appliesTo: predicate broke/.test(error.detail),
  );
});

test('a sandboxed decision with no named reason is refused too, not just a bad verdict', () => {
  const packDir = makePack('pipe-mute', `
export default {
  id: 'pipe-mute',
  decide() { return { verdict: 'HELD', action: 'forward' }; },
};
`);

  assert.throws(
    () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10) }),
    (error) => error.code === 'worker_protocol' && /named reason/.test(error.detail),
    'the boundary checked the verdict and the action and let the reason through',
  );
});

test('a pack that hangs is killed and named, rather than hanging the frame', () => {
  const packDir = makePack('pipe-hangs', `
export default {
  id: 'pipe-hangs',
  decide() { while (true) {} },
};
`);

  assert.throws(
    () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10), timeoutMs: 150 }),
    code('worker_timeout'),
  );
});

test('a pack that announces another id is not the pack the registry allowed', () => {
  const packDir = makePack('pipe-honest-name', `
export default {
  id: 'pipe-a-different-name',
  decide() { return { verdict: 'HELD', action: 'forward', reason: 'hi' }; },
};
`);

  assert.throws(
    () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10) }),
    code('worker_mismatch'),
  );
});

test('the child refuses to run for a role it was not initialized for', () => {
  const packDir = makePack('pipe-role', `
export default { id: 'pipe-role', decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; } };
`);

  const run = (init) => spawnSync(process.execPath, [child, join(packDir, 'index.js')], {
    input: JSON.stringify(init),
    encoding: 'utf8',
  });

  const wrongRole = run({ kind: 'init', worker: 1, role: 'srv', permissions: ['decide'] });
  assert.match(wrongRole.stdout, /worker_role/);

  const noRule = run({ kind: 'init', worker: 1, role: 'packs', permissions: ['observe'] });
  assert.match(noRule.stdout, /worker_role/);

  const wrongWire = run({ kind: 'init', worker: 2, role: 'packs', permissions: ['observe', 'decide'] });
  assert.match(wrongWire.stdout, /worker_protocol/);

  const ok = run({ kind: 'init', worker: 1, role: 'packs', permissions: ['observe', 'decide'] });
  assert.match(ok.stdout, /"kind":"ready"/);
});

// The manifest is input, and the worker reads it before it spawns anything, so
// a manifest the lint would refuse cannot reach the child by another door. Each
// of these used to answer about the child - `undefined announced itself as p`,
// or a TypeError out of `resolve` that arrived as an engine error.
test('a manifest with no name is refused before the child exists', () => {
  const packDir = makePack('pipe-nameless', `
export default { id: 'pipe-nameless', decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; } };
`, { name: undefined });

  assert.throws(
    () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10) }),
    code('bad_pack'),
  );
});

test('a manifest with no entry is refused, not defaulted to index.js', () => {
  for (const entry of [undefined, '', 42, ['index.js']]) {
    const packDir = makePack('pipe-no-entry', `
export default { id: 'pipe-no-entry', decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; } };
`, { entry });

    assert.throws(
      () => runWorker({ packDir, events: [event()], rendering: rendering(), budget: createBudget(10) }),
      code('missing_entry'),
      `entry ${JSON.stringify(entry)} is refused`,
    );
  }
});

test('the same manifest rule holds for the in-process loader', async () => {
  const packDir = makePack('pipe-loader-entry', `
export default { id: 'pipe-loader-entry', decide() { return { verdict: 'HELD', action: 'forward', reason: 'ok' }; } };
`, { entry: 42 });

  await assert.rejects(loadPack(packDir), code('missing_entry'));
});
