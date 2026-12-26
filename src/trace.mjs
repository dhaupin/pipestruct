import { ACTIONS, OP_CLASSES, VERDICT } from './contract.mjs';
import { assertOptions, refuse, show } from './refusals.mjs';
import { assertTier } from './tiers.mjs';
import { copyFrozen } from './copy.mjs';

export const TRACE_SCHEMA = 'trace: 1';
export const TRACE_MODES = Object.freeze(['live', 'simulate', 'audit']);

export function assertTraceMode(mode) {
  if (!TRACE_MODES.includes(mode)) refuse('bad_usage', `a trace mode is ${TRACE_MODES.join(', ')}, got ${show(mode)}`);
  return mode;
}

// The trace is written before the forward, never assembled after the run.
// A record reconstructed at the end is a summary, and a summary is what you
// get when you could not afford a record.
export function createTrace(options = {}) {
  const { pipe, tier = 'private', mode = 'live', budget = null } = assertOptions(options, 'createTrace');
  if (typeof pipe !== 'string' || pipe.length === 0) refuse('bad_usage', 'a trace names its pipe');
  assertTier(tier);
  assertTraceMode(mode);
  if (budget !== null && (!Number.isInteger(budget) || budget < 0)) {
    refuse('bad_usage', `a trace budget is a non-negative whole number of calls, got ${show(budget)}`);
  }
  const entries = [];
  return Object.freeze({
    pipe,
    tier,
    mode,
    plan(entry) {
      // The trace is append-only. The entry and everything nested in it is
      // copied before it is stored, so a caller that keeps the object it
      // planned with cannot rewrite the record after the effect it names.
      let own;
      try {
        own = { phase: 'plan', ...entry };
      } catch (error) {
        refuse('bad_usage', `a trace plan entry could not be read: ${show(error)}`);
      }
      entries.push(copyFrozen(own));
    },
    settle(event, outcome) {
      entries.push(copyFrozen({ phase: 'settle', event, outcome }));
    },
    get entries() {
      return Object.freeze([...entries]);
    },
    toJSON() {
      // A caller may keep the JSON, so the list is a frozen copy rather than
      // the live append point. The entries themselves were frozen at plan or
      // settle time.
      return Object.freeze({ schema: TRACE_SCHEMA, pipe, tier, mode, budget, entries: Object.freeze([...entries]) });
    },
  });
}

// A trace file is input a caller names, and the marker is not the shape: a
// document that carried `trace: 1` and no entries reached `audit` and threw a
// `TypeError` out of `.filter`, which the CLI reports as exit 70 - an engine bug
// - when the file was the bug. `receipt` threw from `actionOf` for the same
// reason. Everything downstream reads `entries` and the fields of each one, so
// the door checks that much and no more.
export function fromJSON(json) {
  // A trace is input, and every reader of it groups by entries and fields. The
  // document is copied once and frozen, then every check reads the copy. A
  // stateful getter could otherwise answer the marker to this door and a
  // different document to `audit`, and the record would be judged against a
  // shape the caller did not keep.
  let own;
  try {
    own = copyFrozen(json);
  } catch (error) {
    refuse('trace_missing', `${TRACE_SCHEMA} could not be read: ${show(error)}`);
  }
  if (!own || own.schema !== TRACE_SCHEMA) {
    refuse('trace_missing', `expected ${TRACE_SCHEMA}, got ${show(own?.schema)}`);
  }
  // The pipe is the trace's subject, and a receipt names it. A number or a
  // boolean here would be coerced into "7" or "true" by `String`, which is a
  // record naming a pipe nobody wrote; the file is the bug, so it is refused at
  // the same door that checks the marker.
  if (typeof own.pipe !== 'string' || own.pipe.length === 0) {
    refuse('trace_missing', `${TRACE_SCHEMA} names its pipe, and this one has ${describe(own.pipe)}`);
  }
  if (own.tier !== undefined) assertTier(own.tier);
  if (own.mode !== undefined) assertTraceMode(own.mode);
  if (own.budget !== undefined && own.budget !== null && (!Number.isInteger(own.budget) || own.budget < 0)) {
    refuse('trace_missing', `${TRACE_SCHEMA} carries a non-negative whole-number budget, and this one has ${describe(own.budget)}`);
  }
  if (!Array.isArray(own.entries)) {
    refuse('trace_missing', `${TRACE_SCHEMA} carries an entries list, and this one has ${describe(own.entries)}`);
  }
  for (const entry of own.entries) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      refuse('trace_missing', `an entry in the trace is ${describe(entry)}, and an entry is an object with a phase`);
    }
    if (entry.phase !== 'plan' && entry.phase !== 'settle') {
      refuse('trace_missing', `an entry phase is plan or settle, and this one has ${describe(entry.phase)}`);
    }
    // An event name is the identity every reader groups by: audit maps a settle
    // to its plan, replay rebuilds the event, and a receipt names it. A missing
    // or non-string name cannot be compared, so it is not a trace entry.
    if (typeof entry.event !== 'string' || entry.event.length === 0) {
      refuse('trace_missing', `an entry event is a non-empty string, and this one has ${describe(entry.event)}`);
    }
    // A plan class is the operation shape audit's last-write and ordering
    // properties read. A missing class skipped the coalescible check and let a
    // write pass as if it could not be stale, so the door checks it too.
    if (entry.phase === 'plan' && !OP_CLASSES.includes(entry.class)) {
      refuse('trace_missing', `a plan class is one of ${OP_CLASSES.join(', ')}, and this one has ${describe(entry.class)}`);
    }
    if (entry.phase === 'plan' && !ACTIONS.includes(entry.action)) {
      refuse('trace_missing', `a plan action is one of ${ACTIONS.join(', ')}, and this one has ${describe(entry.action)}`);
    }
    if (entry.phase === 'plan' && entry.key !== undefined && entry.key !== null
      && (typeof entry.key !== 'string' || entry.key.length === 0)) {
      refuse('trace_missing', `a plan key is a non-empty string or nothing, and this one has ${describe(entry.key)}`);
    }
    // A plan without a sequence is not a plan the order check can read. The
    // property used to skip it and report the trace as ordered, which is the
    // fail-open shape this door exists to refuse.
    if (entry.phase === 'plan' && !Number.isInteger(entry.seq)) {
      refuse('trace_missing', `a plan seq is a whole number, and this one has ${describe(entry.seq)}`);
    }
  }
  return own;
}

const describe = (value) =>
  (value === null ? 'null' : value === undefined ? 'nothing' : Array.isArray(value) ? 'a list' : `a ${typeof value}`);

// Audit reads a trace offline and asks whether the decisions were legal.
// It never dials, and it never trusts the run to have been honest.
export function audit(trace) {
  const t = fromJSON(trace);
  const findings = [];
  const plans = t.entries.filter((entry) => entry.phase === 'plan');
  const settles = t.entries.filter((entry) => entry.phase === 'settle');
  const planById = new Map(plans.map((plan) => [plan.event, plan]));

  // A settle that reached a rendering is a forward. A deferral or a drop
  // settles too, and says so, so nothing has to be guessed.
  const forwards = settles.filter((settle) => settle.outcome?.rendering);
  const settledEvents = new Set(settles.map((settle) => settle.event));

  // 1. Conservation. Every planned event carries a named reason, and a
  // forward that was planned must settle. An unsettled forward vanished, and a
  // settle with no plan is an effect nobody decided. A squash closes its merge
  // group under a synthesized `squash:` id, so that settle is legal when a
  // merge plan for the same key or event is present; every other orphan is not.
  const mergeNames = new Set();
  for (const plan of plans) {
    if (plan.action !== 'merge') continue;
    if (typeof plan.key === 'string') mergeNames.add(plan.key);
    if (typeof plan.event === 'string') mergeNames.add(plan.event);
  }
  const isMergeFlush = (settle) => typeof settle.event === 'string'
    && settle.event.startsWith('squash:')
    && mergeNames.has(settle.event.slice('squash:'.length));
  for (const settle of settles) {
    if (!planById.has(settle.event) && !isMergeFlush(settle)) {
      findings.push(finding(1, settle.event, 'settled without a plan'));
    }
  }
  for (const plan of plans) {
    if (typeof plan.reason !== 'string' || plan.reason.length === 0) {
      findings.push(finding(1, plan.event, 'no named reason'));
    }
    // A merge settles through its flush, and a deferral is queued rather than
    // effected: neither owes a settle of its own. Demanding one for a defer made
    // a legal run audit as LEAKED.
    if (!settledEvents.has(plan.event) && plan.action !== 'merge' && plan.action !== 'defer') {
      findings.push(finding(1, plan.event, `planned ${plan.action} and never settled`));
    }
  }

  // 2. Last write wins per key. Whatever a coalescible key forwarded last must
  // be the final write for that key. An earlier forward is legal only when it
  // was a named exemption, so a stale value can never be the surviving effect.
  // A drop declines the write and a defer queues it, so neither is a later
  // write that supersedes an earlier forward. A forward that settled as a
  // deferral for budget or pace did not write either. Counting those as the
  // final write made a legal run audit as LEAKED.
  const deferredEvents = new Set();
  for (const settle of settles) {
    if (settle.outcome?.deferred === true) deferredEvents.add(settle.event);
  }
  const lastByKey = new Map();
  for (const plan of plans) {
    if (plan.class === 'coalescible' && plan.key !== null && plan.key !== undefined
      && plan.action !== 'drop' && plan.action !== 'defer' && !deferredEvents.has(plan.event)) {
      lastByKey.set(plan.key, plan.event);
    }
  }
  const forwardsByKey = new Map();
  for (const settle of forwards) {
    const plan = planById.get(settle.event);
    if (!plan || plan.class !== 'coalescible' || plan.key === null || plan.key === undefined) continue;
    const list = forwardsByKey.get(plan.key) ?? [];
    list.push(plan.event);
    forwardsByKey.set(plan.key, list);
  }
  for (const [key, forwarded] of forwardsByKey) {
    const last = lastByKey.get(key);
    if (forwarded[forwarded.length - 1] !== last) {
      findings.push(finding(2, forwarded[forwarded.length - 1], `${key} left ${last} unforwarded`));
    }
  }

  // 3. Idempotence. One effect per delivery identity.
  const seen = new Set();
  for (const settle of settles) {
    if (seen.has(settle.event)) findings.push(finding(3, settle.event, 'settled twice'));
    seen.add(settle.event);
  }

  // 4. Budget boundedness. The settled forwards never exceed the declared budget.
  if (Number.isInteger(t.budget) && forwards.length > t.budget) {
    findings.push(finding(4, null, `${forwards.length} forwards against a budget of ${t.budget}`));
  }

  // 5. Attribution. A forward names who spent, on what capability, out of which
  // budget line. A record that cannot answer that is a LEAKED finding, because
  // the custody claim is the only thing that makes a forward auditable at all.
  for (const plan of plans) {
    if (plan.action !== 'forward' && plan.action !== 'degrade') continue;
    const who = plan.attribution;
    // The property names three facts, so the check asks for three. A consumer
    // alone used to pass, which let a forward that spent an unnamed budget on
    // an unnamed capability read as attributed.
    const missing = !who || typeof who !== 'object' || Array.isArray(who)
      ? ['consumer', 'capability', 'budget']
      : [
        typeof who.consumer === 'string' && who.consumer.length > 0 ? null : 'consumer',
        typeof who.capability === 'string' && who.capability.length > 0 ? null : 'capability',
        Number.isInteger(who.budget) && who.budget >= 0 ? null : 'budget',
      ].filter(Boolean);
    if (missing.length > 0) {
      findings.push(finding(5, plan.event, `forwarded without ${missing.join(', ')}`));
    }
  }

  // 6. Ordering per key. The forwarded order matches the arrival order.
  const lastSeq = new Map();
  for (const settle of forwards) {
    const plan = planById.get(settle.event);
    if (!plan || plan.key === null || plan.key === undefined) continue;
    const previous = lastSeq.get(plan.key);
    if (previous !== undefined && plan.seq < previous) {
      findings.push(finding(6, plan.event, `seq ${plan.seq} forwarded after ${previous}`));
    }
    lastSeq.set(plan.key, plan.seq);
  }

  return Object.freeze({
    ok: findings.length === 0,
    verdict: findings.length ? VERDICT.LEAKED : VERDICT.HELD,
    findings: Object.freeze(findings.map((item) => Object.freeze({ ...item }))),
  });
}

function finding(property, event, detail) {
  return { property, event, detail, verdict: VERDICT.LEAKED };
}
