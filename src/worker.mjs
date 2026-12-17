import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isAction, isVerdict } from './contract.mjs';
import { PERMISSION } from './fabric.mjs';
import { runPipe } from './harness.mjs';
import { LAYER } from './layers.mjs';
import { refuse } from './refusals.mjs';

const CHILD = join(dirname(fileURLToPath(import.meta.url)), 'worker-child.mjs');

// Run a pack out of process. The registry gate happens before the process
// exists, so a pack the registry does not allow never starts, and the child is
// handed a role and the rules it may use rather than the ability to declare
// them for itself.
//
// This is a capability boundary and not a memory sandbox: the child is another
// Node process under the same user, so it can read what that user can read.
// What it cannot do is reach the frame's state, budget, trace or rendering,
// because none of them are in its process and none of them are in the protocol.
export function runWorker({
  packDir,
  events,
  rendering,
  budget,
  tier = 'private',
  at = 0,
  fabric = null,
  traveler = null,
  timeoutMs = 5000,
  maxBuffer = 8 * 1024 * 1024,
}) {
  const manifestPath = join(packDir, 'pack.json');
  if (!existsSync(manifestPath)) refuse('bad_manifest', `${packDir} has no pack.json`);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const name = manifest.name;
  const entry = join(packDir, manifest.entry ?? 'index.js');
  if (!existsSync(entry)) refuse('missing_entry', `${name}: ${manifest.entry}`);

  if (fabric) {
    if (!traveler) refuse('unknown_traveler', `pipe ${name} needs a traveler`);
    traveler.assert(PERMISSION.DECIDE, `pipe:${name}`);
  }

  const input = [
    JSON.stringify({
      kind: 'init',
      role: LAYER.PACKS,
      permissions: traveler?.permissions ? [...traveler.permissions] : [PERMISSION.OBSERVE, PERMISSION.DECIDE],
      pack: entry,
    }),
    ...events.map((event) => JSON.stringify({ kind: 'event', event })),
  ].join('\n');

  const result = spawnSync(process.execPath, [CHILD, entry], {
    input,
    timeout: timeoutMs,
    maxBuffer,
    encoding: 'utf8',
  });

  if (result.error?.code === 'ETIMEDOUT') refuse('worker_timeout', `${name} exceeded ${timeoutMs}ms`);
  if (result.error) refuse('worker_failed', `${name}: ${result.error.message}`);
  if (result.status !== 0 && !result.stdout) {
    refuse('worker_failed', `${name}: exit ${result.status} ${result.stderr?.slice(0, 400) ?? ''}`.trim());
  }

  const messages = result.stdout
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return refuse('worker_protocol', `${name}: unparseable line from the worker`);
      }
    });

  const ready = messages.find((message) => message.kind === 'ready');
  if (!ready) {
    const refusal = messages.find((message) => message.kind === 'refused');
    refuse(refusal?.code ?? 'worker_protocol', refusal?.detail ?? `${name} never became ready`);
  }
  // The manifest names the pipe and the registry granted that name, so a worker
  // that claims to be something else is not the pack that was allowed.
  if (ready.id && ready.id !== name) {
    refuse('worker_mismatch', `${name} announced itself as ${ready.id}`);
  }

  const decisions = messages.filter((message) => message.kind === 'decided');
  const refused = messages.filter((message) => message.kind === 'refused');
  if (refused.length > 0) refuse(refused[0].code, refused[0].detail);

  let index = 0;
  return runPipe({
    pack: { id: name, decide: () => refuse('worker_protocol', `${name}: no decision`) },
    events,
    rendering,
    budget,
    tier,
    at,
    fabric,
    traveler,
    // The core decides nothing here. It pulls one decision per event from the
    // sandboxed process and settles it exactly as it would settle its own.
    decider: () => {
      const decided = decisions[index];
      index += 1;
      if (!decided) refuse('worker_protocol', `${name}: missing a decision`);
      if (!isVerdict(decided.decision?.verdict) || !isAction(decided.decision?.action)) {
        refuse('worker_protocol', `${name}: ${JSON.stringify(decided.decision).slice(0, 200)}`);
      }
      return decided.decision;
    },
  });
}
