#!/usr/bin/env node
import { verbTable } from '../src/verbs.mjs';
import { PipeRefusal } from '../src/refusals.mjs';

const USAGE = `pipestruct - the pipe

  pipestruct version
  pipestruct agent <file.md>            # validate an agent definition
  pipestruct agents <dir>               # validate a directory of them
  pipestruct receipt <trace.json> [--pack <dir>] [--events <file>]
                                        # a .this receipt, plus origin and recipe
  pipestruct fanout --action <id> <trace.json>...
                                        # one named action over its attempts
  pipestruct agentSchema                # the agent schema as data
  pipestruct lint <packs-dir>
  pipestruct packs <packs-dir>
  pipestruct run --pack <dir> --events <file.json> [--tier staging] [--budget 100] [--rendering virtual] [--ledger <file>] [--traveler <file>] [--trace <file>]
  pipestruct replay --trace <file.json> --pack <dir>
  pipestruct audit --trace <file.json>
  pipestruct layers [<root>]
  pipestruct core [<root>]
  pipestruct stage <lifecycle> <phase>
  pipestruct registry
  pipestruct hooks
  pipestruct tiers
  pipestruct refusals

Exit codes: 0 held, 1 finding, 2 refusal, 70 an engine error (a bug in pipestruct itself: the stack is printed, and no CI rule reads it as a decision).`;

const [, , verb, ...rest] = process.argv;

if (!verb || verb === 'help' || verb === '--help' || verb === '-h') {
  console.log(USAGE);
  process.exit(0);
}

// `pipestruct version` is the verb, and the flags every npm binary is expected
// to answer are the same answer. `npm -v` is the convention this package lives
// under, so `-v` means version here rather than a verbose mode that does not
// exist.
const normalized = verb === '--version' || verb === '-v' || verb === '-V' ? 'version' : verb;
const handler = verbTable[normalized];
if (!handler) {
  console.error(JSON.stringify({ ok: false, code: 'pipestruct_unknown_verb', detail: verb }, null, 2));
  process.exit(2);
}

try {
  const result = await handler(parse(rest));
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok === false ? 1 : 0);
} catch (error) {
  if (error instanceof PipeRefusal) {
    console.error(JSON.stringify(error.toJSON(), null, 2));
    process.exit(2);
  }
  // Anything else is this engine's bug, and it is not a decision: exiting 1
  // would tell a caller "a finding" and let a broken run pass for a checked
  // one. 70 is the sysexits code for an internal error, so the crash is loud,
  // distinguishable, and outside the three codes the contract defines.
  console.error(`pipestruct: an engine error, not a refusal - this is a bug: ${error?.message ?? error}`);
  console.error(error?.stack ?? '');
  process.exit(70);
}

function parse(argv) {
  const args = {};
  let positional = 0;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = coerce(next, key);
        index += 1;
      }
    } else {
      if (positional === 0) args.dir = token;
      (args.positional ??= []).push(token);
      positional += 1;
    }
  }
  if (args.pack) args.packDir = args.pack;
  if (args.events) args.eventsPath = args.events;
  if (args.trace) args.tracePath = args.trace;
  return args;
}

function coerce(value, key) {
  // Only a count is a number. A file named `123`, a pack directory named
  // `123`, or an action id `123` is a string the caller typed, and turning it
  // into a number made a valid path or id impossible to pass.
  if (key === 'budget' && /^\d+$/.test(value)) return Number(value);
  return value;
}
