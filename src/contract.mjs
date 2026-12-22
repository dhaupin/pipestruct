import { assertOptions, refuse } from './refusals.mjs';

export const VERDICT = Object.freeze({
  HELD: 'HELD',
  SHAPED: 'SHAPED',
  LEAKED: 'LEAKED',
  BOUNDED: 'BOUNDED',
  SKIPPED: 'skipped',
  UNREADABLE: 'unreadable',
});

export const VERDICTS = Object.freeze(Object.values(VERDICT));

// The two honest non-verdicts. They report and never colour a ledger.
export const NON_VERDICT = Object.freeze(new Set([VERDICT.SKIPPED, VERDICT.UNREADABLE]));

export const ACTION = Object.freeze({
  FORWARD: 'forward',
  MERGE: 'merge',
  DEFER: 'defer',
  DROP: 'drop',
  DEGRADE: 'degrade',
});

export const ACTIONS = Object.freeze(Object.values(ACTION));

// The operation classes. The class belongs to the operation, not the pipe.
export const OP_CLASS = Object.freeze({
  READ: 'read',
  SQUASHABLE: 'squashable',
  COALESCIBLE: 'coalescible',
  SERIAL: 'serial',
});

export const OP_CLASSES = Object.freeze(Object.values(OP_CLASS));

export function isVerdict(value) {
  return VERDICTS.includes(value);
}

export function isAction(value) {
  return ACTIONS.includes(value);
}

export const MERGE_MODES = Object.freeze(['coalesce', 'squash']);

// Every decider crosses this door: in process, through a mash, or in a sandbox.
// The verdict and the action are a vocabulary. The reason is the record's answer
// to "why", so a decision without one is not a decision, and the receipt it
// would produce is a receipt with a hole in it that only an audit finds. The key
// becomes a merge group and a map key, and the merge mode picks between two
// effects that are not the same, so a typo in either is a silent change of
// meaning rather than a shape a reader can see.
export function assertDecision(decided) {
  if (!decided || typeof decided !== 'object' || Array.isArray(decided)) {
    refuse('bad_decision', 'a decision is an object');
  }
  if (!isVerdict(decided.verdict)) refuse('unknown_verdict', String(decided.verdict));
  if (!isAction(decided.action)) refuse('unknown_action', String(decided.action));
  if (typeof decided.reason !== 'string' || decided.reason.length === 0) {
    refuse('bad_decision', 'a decision needs a named reason, and a reason is a string');
  }
  if (decided.key != null && (typeof decided.key !== 'string' || decided.key.length === 0)) {
    refuse('bad_decision', `a decision key is a non-empty string or nothing, got ${typeof decided.key === 'string' ? JSON.stringify(decided.key) : typeof decided.key}`);
  }
  const mode = decided.extra?.mergeMode;
  if (mode !== undefined && !MERGE_MODES.includes(mode)) {
    refuse('bad_decision', `a merge mode is ${MERGE_MODES.join(' or ')}, got ${String(mode)}`);
  }
  // Frozen here, not where it is built, because this is the door every decider
  // crosses. The harness hands the decision to the afterDecide hooks, and a
  // hook that may only observe must not be able to change the action, the
  // reason, or the merge mode nested in extra: the first two are the receipt
  // and the third is the effect.
  return deepFreeze(decided);
}

export function decision(options = {}) {
  const { verdict, action, reason, key = null, extra = null } = assertOptions(options, 'decision');
  return Object.freeze(assertDecision({ verdict, action, reason, key, extra }));
}

export function receipt(options = {}) {
  const { pipe, event, decided, outcome = null, at = 0, attribution = null } = assertOptions(options, 'receipt');
  // The receipt reads the event and the decision it names. A missing one is a
  // receipt with a hole in it, and `event.id` on nothing is a TypeError out of
  // the constructor that exists to write the record.
  if (typeof pipe !== 'string' || pipe.length === 0) refuse('bad_usage', 'a receipt names its pipe');
  if (!event || typeof event !== 'object') refuse('bad_event', 'a receipt needs the event it recorded');
  if (!decided || typeof decided !== 'object') refuse('bad_decision', 'a receipt needs the decision it recorded');
  return Object.freeze({
    pipe,
    event: event.id,
    key: event.key ?? null,
    class: event.class,
    attribution,
    verdict: decided.verdict,
    action: decided.action,
    reason: decided.reason,
    outcome,
    at,
  });
}

// An event is input, and input is read only. The record names the event - its
// id, its key, its class - and the effect is built from it, so an event a hook
// or a pack can still write to is a record that can be rewritten after it was
// made. That is the one thing the frame promises cannot happen, and a return
// value was the only door it was watching. Bounded, because a payload can be
// deep and a cycle cannot be walked twice.
const FREEZE_DEPTH = 16;

export function deepFreeze(value, depth = FREEZE_DEPTH, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object' || depth === 0) return value;
  if (seen.has(value)) return value;
  seen.add(value);
  for (const key of Object.keys(value)) deepFreeze(value[key], depth - 1, seen);
  return Object.freeze(value);
}

export function isNonVerdict(verdict) {
  return NON_VERDICT.has(verdict);
}
