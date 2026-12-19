#!/usr/bin/env node
// Read a `.this` tree and carry its records through one pipe, on the virtual
// rendering, so a sync can be inspected before it costs a single call.
//
//   node examples/dotthis-consumer/run.mjs /path/to/project

import { createBudget } from '../../src/levers.mjs';
import { createRenderings, resolveRendering } from '../../src/renderings.mjs';
import { runPipe } from '../../src/harness.mjs';
import { planFromThis } from './index.mjs';
import squashPack from '../../packs/public/pipe-tree-squash/index.js';

const root = process.argv[2];
if (!root) {
  console.error('usage: node examples/dotthis-consumer/run.mjs <dir holding .this>');
  process.exit(2);
}

const { manifest, events, refusals } = planFromThis(`${root}/.this`);
const byClass = events.filter((event) => event.class === 'squashable');

const result = runPipe({
  pack: squashPack,
  events: byClass,
  rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'staging' }),
  budget: createBudget(100),
  tier: 'staging',
});

console.log(
  JSON.stringify(
    {
      spec: manifest.spec,
      events: events.length,
      squashable: byClass.length,
      refusals,
      forwards: result.receipts.filter((row) => row.outcome === 'virtual').length,
      receipts: result.receipts,
    },
    null,
    2,
  ),
);
