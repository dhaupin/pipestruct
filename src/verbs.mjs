import { audit, fromJSON } from './trace.mjs';
import { accessSync, constants, existsSync, lstatSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { LAYER_PERMISSIONS, OBJECT_KINDS, PERMISSIONS, createFabric } from './fabric.mjs';
import { STAGE_NAMES, createStage } from './stages.mjs';
import { HOOKS, POINTS } from './hooks.mjs';
import { lintCore, lintLayers } from './layers.mjs';
import { lintPacks } from './lint.mjs';
import { confineEntry } from './surface.mjs';
import { loadPack, loadPacks } from './packs.mjs';
import { createBudget } from './levers.mjs';
import { createFileLedger, createLedgerBudget } from './ledger.mjs';
import { loadTraveler, watchTraveler } from './traveler.mjs';
import { createRenderings, resolveRendering } from './renderings.mjs';
import { runPipe } from './harness.mjs';
import { readWorkerSpec, runForeignWorker } from './worker.mjs';
import { fanoutFor, recordsFor } from './records.mjs';
import { CODES, PREFIX, isRefusal, pathExists, readJsonFile, refuse, writeBytesFile, writeJsonFile, errorText } from './refusals.mjs';
import { TIERS } from './tiers.mjs';
import { AGENT_TOOLS, PERMISSION_MODES, agentFromFile } from './agent.mjs';

export const VERSION = '1.1.1';

// A foreign pack is named by its manifest, and both the live path and the
// replay path read that name. The check lives here so a second door cannot
// read `.name` off whatever `pack.json` parsed to and turn a bad file into a
// TypeError out of the verb. The entry is checked at this door too: a worker
// pack's entry may be a host-native file, but it is still required, still
// inside the pack, and still a regular file. The worker profile changes who
// runs it, not whether the manifest declares one.
const manifestName = (packDir) => {
  const manifestPath = join(packDir, 'pack.json');
  const manifest = readJsonFile(manifestPath, 'bad_manifest', { noFollow: true }).value;
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    refuse('bad_manifest', `${manifestPath} is not a manifest object`);
  }
  if (typeof manifest.name !== 'string' || manifest.name.length === 0) {
    refuse('bad_manifest', `${manifestPath} needs a name`);
  }
  if (typeof manifest.entry !== 'string' || manifest.entry.length === 0) {
    refuse('bad_manifest', `${manifestPath} needs an entry`);
  }
  const entryPath = confineEntry(packDir, manifest.entry);
  let info;
  try {
    info = statSync(entryPath);
  } catch (error) {
    refuse('bad_manifest', `${entryPath}: ${errorText(error)}`);
  }
  if (!info.isFile()) refuse('bad_manifest', `${entryPath} is not a regular file`);
  return manifest.name;
};

// One door. The CLI projects this table, and MCP and headless come later and
// project the same table rather than growing a second one.
const verbs = {
  version: () => ({ ok: true, verb: 'version', version: VERSION, schema: 'pipes: 1' }),

  // An agent definition is the one artifact that says what an agent may do and
  // what gate it runs behind, so it is checked before anything imports it: the
  // same reason a pack is linted before it is loaded.
  agent: ({ dir }) => {
    if (typeof dir !== 'string' || dir.length === 0) refuse('bad_usage', 'pipestruct agent <file.md>');
    const agent = agentFromFile(dir);
    return {
      ok: true,
      verb: 'agent',
      file: dir,
      name: agent.name,
      tools: agent.tools,
      model: agent.model,
      permissionMode: agent.permissionMode,
      gate: agent.gate,
    };
  },

  // A directory of definitions is what a repo actually carries, so the gate
  // reads the directory and names each file rather than stopping at the first
  // bad one. Exit 1 is a finding (some file is wrong); exit 2 stays a refusal.
  agents: ({ dir }) => {
    if (typeof dir !== 'string' || dir.length === 0) refuse('bad_usage', 'pipestruct agents <dir>');
    let files;
    try {
      files = readdirSync(dir).filter((file) => file.endsWith('.md')).sort();
    } catch (error) {
      refuse('bad_usage', `${dir}: ${error?.code === 'ENOENT' ? 'no such directory' : errorText(error)}`);
    }
    if (files.length === 0) refuse('bad_manifest', `${dir} has no .md agent definitions`);
    const verdicts = files.map((file) => {
      try {
        const agent = agentFromFile(join(dir, file));
        return {
          file,
          ok: true,
          name: agent.name,
          tools: agent.tools.length,
          provider: agent.gate?.provider ?? null,
          stages: agent.gate?.stages ?? null,
        };
      } catch (error) {
        if (!isRefusal(error)) throw error;
        return { file, ok: false, code: error.code, detail: error.detail };
      }
    });
    return { ok: verdicts.every((verdict) => verdict.ok), verb: 'agents', dir, verdicts };
  },

  // A trace is the record of what happened; a `.this` receipt is the same claim
  // in a shape another tree can carry. The verb does the translation and nothing
  // else: no clock beyond the one stamp, no dial, no state.
  receipt: ({ file, dir, pack, events, by, location, out }) => {
    const path = file ?? dir;
    if (typeof path !== 'string' || path.length === 0) {
      refuse('bad_usage', 'pipestruct receipt <trace.json> [--pack <dir>] [--events <file>]');
    }
    if (pack !== undefined && pack !== null && (typeof pack !== 'string' || pack.length === 0)) {
      refuse('bad_usage', 'pipestruct receipt <trace.json> [--pack <dir>] [--events <file>]');
    }
    if (events !== undefined && events !== null && (typeof events !== 'string' || events.length === 0)) {
      refuse('bad_usage', 'pipestruct receipt <trace.json> [--pack <dir>] [--events <file>]');
    }
    if (by !== undefined && by !== null && (typeof by !== 'string' || by.length === 0)) {
      refuse('bad_usage', 'pipestruct receipt <trace.json> [--by <producer>]');
    }
    if (location !== undefined && location !== null && (typeof location !== 'string' || location.length === 0)) {
      refuse('bad_usage', 'pipestruct receipt <trace.json> [--location <body.json>]');
    }
    if (out !== undefined && out !== null && (typeof out !== 'string' || out.length === 0)) {
      refuse('bad_usage', 'pipestruct receipt <trace.json> [--out <record.json>]');
    }
    const records = recordsFor({
      tracePath: path,
      packDir: pack ?? null,
      eventsPath: events ?? null,
      version: VERSION,
      by: by ?? 'pipestruct',
      location: location ?? null,
    });
    // One body, three claims. `--pack` is what turns a receipt into a forging
    // anybody can repeat, so the file carries all three when it is given.
    const written = records.origin ? records : records.receipt;
    if (out) writeJsonFile(out, written);
    return { ok: true, verb: 'receipt', out: out ?? null, ...records, record: records.receipt };
  },

  // A fan-out is one named action over its attempts. The action id is the
  // caller's claim, the traces are the evidence, and the body it writes is the
  // document the record's hash points at. A missing action is a usage refusal,
  // never a default id, because a default would silently put unrelated attempts
  // under one action.
  fanout: ({ action, positional, location, out, by }) => {
    const traces = Array.isArray(positional) ? positional : [];
    if (typeof action !== 'string' || action.length === 0) {
      refuse('bad_usage', 'pipestruct fanout --action <id> <trace.json>... [--location <body.json>] [--out <record.json>]');
    }
    if (by !== undefined && by !== null && (typeof by !== 'string' || by.length === 0)) {
      refuse('bad_usage', 'pipestruct fanout --by <producer>');
    }
    if (location !== undefined && location !== null && (typeof location !== 'string' || location.length === 0)) {
      refuse('bad_usage', 'pipestruct fanout --location <body.json>');
    }
    if (out !== undefined && out !== null && (typeof out !== 'string' || out.length === 0)) {
      refuse('bad_usage', 'pipestruct fanout --out <record.json>');
    }
    const bodyLocation = location ?? `fanout-${String(action).replace(/[^A-Za-z0-9._-]+/g, '-')}.json`;
    const result = fanoutFor({ action, traces, by: by ?? 'pipestruct', location: bodyLocation });
    writeBytesFile(bodyLocation, result.bytes);
    if (out) writeJsonFile(out, result.record);
    return {
      ok: true,
      verb: 'fanout',
      out: out ?? null,
      body: { sha256: result.record.payload.sha256, location: bodyLocation, attempts: result.record.meta.attempts },
      record: result.record,
    };
  },

  agentSchema: () => ({
    ok: true,
    verb: 'agentSchema',
    schema: 'pipestruct agent 1',
    fields: ['name', 'description', 'tools', 'model', 'permission_mode', 'color', 'gate'],
    tools: AGENT_TOOLS,
    permissionModes: PERMISSION_MODES,
    gate: {
      fields: ['provider', 'subject', 'stages', 'budget'],
      subjects: ['token', 'channel', 'account', 'address', 'session'],
      stages: STAGE_NAMES,
    },
  }),

  lint: ({ dir }) => {
    if (typeof dir !== 'string' || dir.length === 0) refuse('bad_usage', 'pipestruct lint <packs-dir>');
    const result = lintPacks(dir);
    return { ok: result.ok, verb: 'lint', dir, verdicts: result.verdicts, refusals: result.refusals };
  },

  packs: async ({ dir }) => {
    if (typeof dir !== 'string' || dir.length === 0) refuse('bad_usage', 'pipestruct packs <packs-dir>');
    const packs = await loadPacks(dir);
    return {
      ok: true,
      verb: 'packs',
      dir,
      packs: [...packs.values()].map((pack) => ({
        id: pack.id,
        title: pack.title ?? null,
        properties: pack.properties ?? [],
      })),
    };
  },

  run: async ({ packDir, eventsPath, tier = 'staging', budget = 100, rendering = 'virtual', ledger = null, traveler: travelerPath = null, tracePath = null }) => {
    if (typeof packDir !== 'string' || packDir.length === 0) {
      refuse('bad_usage', 'pipestruct run --pack <dir> --events <file>');
    }
    if (typeof eventsPath !== 'string' || eventsPath.length === 0) {
      refuse('bad_usage', 'pipestruct run --pack <dir> --events <file>');
    }
    if (typeof tier !== 'string' || tier.length === 0) {
      refuse('bad_usage', 'pipestruct run --tier <tier>');
    }
    if (typeof rendering !== 'string' || rendering.length === 0) {
      refuse('bad_usage', 'pipestruct run --rendering <name>');
    }
    if (typeof budget !== 'number' || !Number.isInteger(budget) || budget < 0) {
      refuse('bad_usage', 'pipestruct run --budget <calls>');
    }
    if (ledger !== null && (typeof ledger !== 'string' || ledger.length === 0)) {
      refuse('bad_usage', 'pipestruct run --ledger <file>');
    }
    if (travelerPath !== null && (typeof travelerPath !== 'string' || travelerPath.length === 0)) {
      refuse('bad_usage', 'pipestruct run --traveler <file>');
    }
    if (tracePath !== null && (typeof tracePath !== 'string' || tracePath.length === 0)) {
      refuse('bad_usage', 'pipestruct run --trace <file>');
    }
    const manifestPath = join(packDir, 'pack.json');
    if (!pathExists(manifestPath)) refuse('bad_manifest', `${packDir} has no pack.json`);
    // A pack may be decided elsewhere (`spec/worker.md`). The manifest still
    // names the pipe, so the registry gate and the id check are unchanged.
    const foreign = pathExists(join(packDir, 'worker.json')) ? readWorkerSpec(packDir) : null;
    // The in-process loader checks the manifest it reads. A foreign pack used
    // to skip that door and read `.name` off whatever pack.json parsed to, so a
    // document that was `null` was a TypeError out of `run` rather than a
    // refusal naming the manifest.
    const foreignName = foreign ? manifestName(packDir) : null;
    const pack = foreign ? null : await loadPack(packDir);
    const events = readJsonFile(eventsPath, 'bad_event').value;
    // A file that parses but is not a list of events is the same mistake as one
    // that does not parse: the run has nothing to decide, and saying so is a
    // refusal rather than a TypeError out of the for-of in the harness.
    if (!Array.isArray(events)) refuse('bad_event', `${eventsPath}: expected an array of events`);
    // The trace is the record of the run, so a run whose record cannot be
    // written must not happen: the path is checked here, before the pipe is
    // given an event, rather than discovered after the decisions are made.
    if (tracePath) {
      try {
        accessSync(dirname(tracePath), constants.W_OK);
      } catch (error) {
        refuse('bad_usage', `${tracePath}: ${error?.code === 'ENOENT' ? 'no such directory' : 'is not writable'}`);
      }
      // A trace path that already names a file is checked as that file, not
      // only as a directory that could hold one. A device or a FIFO would
      // accept the run and then block or fail after the events were decided,
      // which is the record arriving after the effect it was meant to witness.
      // `lstat` rather than `existsSync`, because a dangling symlink is not
      // "absent": `existsSync` follows the link, sees nothing, and lets the run
      // happen only for the write at the end to refuse the link. The run's
      // record must be placeable before its first decision.
      let info = null;
      try {
        info = lstatSync(tracePath);
      } catch (error) {
        if (error?.code !== 'ENOENT') refuse('bad_usage', `${tracePath}: ${errorText(error)}`);
      }
      if (info) {
        if (info.isDirectory()) refuse('bad_usage', `${tracePath}: is a directory`);
        if (!info.isFile()) refuse('bad_usage', `${tracePath}: is not a regular file`);
        try {
          accessSync(tracePath, constants.W_OK);
        } catch {
          refuse('bad_usage', `${tracePath}: is not writable`);
        }
      }
    }
    const renderings = createRenderings();
    const resolved = resolveRendering(renderings, rendering, { tier, armedKey: null });
    // A traveler document is how a receipt names a tenant across a restart.
    // Without one the pipe is the consumer, which is the CLI's own case.
    const { fabric, traveler } = travelerPath ? loadTraveler(travelerPath) : { fabric: null, traveler: null };
    const guard = traveler ? watchTraveler({ traveler, path: travelerPath }) : null;
    const spend = ledger
      ? createLedgerBudget({ limit: budget, ledger: createFileLedger(ledger) })
      : createBudget(budget);
    const result = foreign
      ? runForeignWorker({
        id: foreignName,
        command: foreign.command,
        label: foreign.label,
        events,
        rendering: resolved,
        fabric,
        traveler,
        guard,
        budget: spend,
        tier,
        // argv is resolved against the pack directory, so `python3 worker.py`
        // names the file beside the manifest rather than a file in the caller's
        // working directory.
        cwd: packDir,
      })
      : runPipe({
        pack,
        events,
        rendering: resolved,
        fabric,
        traveler,
        guard,
        // A named ledger makes the quota outlive the process. Without one the
        // budget is this run's alone, which is the right default for a test.
        budget: spend,
        tier,
      });
    // The trace is returned either way; `--trace` writes the same object to a
    // file so a receipt can point at it. The run does not learn a second clock.
    if (tracePath) writeJsonFile(tracePath, result.trace);
    return { ok: true, verb: 'run', tier, rendering, ...result, tracePath };
  },

  replay: async ({ tracePath, packDir }) => {
    if (typeof tracePath !== 'string' || tracePath.length === 0 || typeof packDir !== 'string' || packDir.length === 0) {
      refuse('bad_usage', 'pipestruct replay --trace <file> --pack <dir>');
    }
    const trace = fromJSON(readJsonFile(tracePath, 'trace_missing').value);
    // A pack decided elsewhere replays the same way it runs: the child answers
    // the recorded events and this engine settles them, so the determinism
    // claim covers the wire rather than only the in-process path.
    const foreign = pathExists(join(packDir, 'worker.json')) ? readWorkerSpec(packDir) : null;
    const foreignName = foreign ? manifestName(packDir) : null;
    const pack = foreign ? null : await loadPack(packDir);
    const renderings = createRenderings();
    const events = trace.entries
      .filter((entry) => entry.phase === 'plan')
      .map((entry, index) => ({
        id: entry.event,
        key: entry.key,
        class: entry.class,
        seq: entry.seq ?? index,
        payload: null,
      }));
    // A trace without a tier is legal input; the same document created here
    // would carry private, so replay reads the same default rather than
    // failing as unknown_tier.
    const replayTier = trace.tier ?? 'private';
    const rendering = resolveRendering(renderings, 'virtual', { tier: replayTier });
    const budget = createBudget(trace.budget ?? 100);
    const result = foreign
      ? runForeignWorker({
        id: foreignName,
        command: foreign.command,
        label: foreign.label,
        events,
        rendering,
        budget,
        tier: replayTier,
        mode: 'simulate',
        cwd: packDir,
      })
      : runPipe({
        pack,
        events,
        rendering,
        budget,
        tier: replayTier,
        // A replay is not a live run, and the record says which it was.
        mode: 'simulate',
      });
    const replayed = result.trace.entries.filter((entry) => entry.phase === 'plan');
    const original = trace.entries.filter((entry) => entry.phase === 'plan');
    // A replay compares the decision, not only its action. Two runs can both
    // forward and still disagree about the verdict, the reason or the merge
    // key, and reporting those as deterministic is the claim this verb exists
    // to test.
    const same = replayed.length === original.length &&
      replayed.every((entry, index) => {
        const before = original[index];
        return entry.action === before.action
          && entry.verdict === before.verdict
          && entry.reason === before.reason
          && entry.key === before.key;
      });
    return { ok: same, verb: 'replay', decisions: replayed.length, deterministic: same };
  },

  audit: ({ tracePath }) => {
    if (typeof tracePath !== 'string' || tracePath.length === 0) refuse('bad_usage', 'pipestruct audit --trace <file>');
    const trace = readJsonFile(tracePath, 'trace_missing').value;
    const result = audit(trace);
    return { ...result, verb: 'audit', tracePath };
  },

  core: ({ dir = '.' }) => {
    if (typeof dir !== 'string' || dir.length === 0) refuse('bad_usage', 'pipestruct core [<root>]');
    const report = lintCore(dir);
    return { ok: report.ok, verb: 'core', dir, findings: report.findings };
  },

  layers: ({ dir = '.' }) => {
    if (typeof dir !== 'string' || dir.length === 0) refuse('bad_usage', 'pipestruct layers [<root>]');
    const report = lintLayers(dir);
    return { ok: report.ok, verb: 'layers', dir, layers: report.layers, findings: report.findings };
  },

  // The publish gate, run by the repo on itself. A project adds its own steps;
  // this one ships the two gates that need nothing but the tree.
  stage: ({ positional = [] } = {}) => {
    if (!Array.isArray(positional) || positional.length < 2 || typeof positional[0] !== 'string' || typeof positional[1] !== 'string') {
      refuse('bad_usage', 'pipestruct stage <lifecycle> <phase>');
    }
    const [lifecycle, phase] = positional;
    const root = process.cwd();
    const stage = createStage({ lifecycle, phase, require: ['layers', 'packs', 'schema'] });

    // The shape is loaded here, by the operator, before any manifest is read.
    // A contribution does not get to describe itself into validity.
    const registry = createFabric();
    registry.schema({
      id: 'pack',
      version: 1,
      required: ['schemaVersion', 'name', 'entry'],
      fields: {
        schemaVersion: 'number',
        name: 'string',
        entry: 'string',
        description: 'string',
        version: 'string',
      },
    });

    stage.step({
      id: 'layers',
      fn: () => {
        const result = lintLayers(root);
        if (!result.ok) refuse('layer_capability', JSON.stringify(result.findings));
      },
    });
    stage.step({
      id: 'packs',
      fn: () => {
        const result = lintPacks(join(root, 'packs'));
        if (!result.ok) refuse('bad_pack', JSON.stringify(result.refusals));
      },
    });

    stage.step({
      id: 'schema',
      fn: () => {
        const packs = join(root, 'packs', 'public');
        for (const name of readdirSync(packs)) {
          const manifest = join(packs, name, 'pack.json');
          if (!existsSync(manifest)) continue;
          registry.validate({ schema: 'pack/1', value: readJsonFile(manifest, 'bad_pack').value });
        }
      },
    });

    return stage.done();
  },

  registry: () => ({
    ok: true,
    verb: 'registry',
    objects: OBJECT_KINDS,
    permissions: PERMISSIONS,
    layers: LAYER_PERMISSIONS,
  }),

  hooks: () => ({
    ok: true,
    verb: 'hooks',
    points: HOOKS.map((point) => ({ point, may: POINTS[point] })),
  }),

  tiers: () => ({ ok: true, verb: 'tiers', tiers: TIERS }),

  refusals: () => ({ ok: true, verb: 'refusals', prefix: PREFIX, codes: CODES }),
};

// The table is a public door too, and a verb destructures its options. A null
// would be a TypeError from the pattern instead of the usage refusal every
// other door returns, so the wrapper checks the shape once for all of them.
const withOptions = (name, fn) => (options = {}) => {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    refuse('bad_usage', `${name} takes an options object`);
  }
  return fn(options);
};

export const verbTable = Object.fromEntries(
  Object.entries(verbs).map(([name, fn]) => [name, withOptions(name, fn)]),
);
