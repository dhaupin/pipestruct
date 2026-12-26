import { copyFrozen } from './copy.mjs';
import { assertOptions, refuse, show, errorText } from './refusals.mjs';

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
  // A decision is the fields the decider wrote, not the fields its prototype
  // answers. Copying owns the verdict, the action, the reason, the key and the
  // merge mode before any of them is read, so a prototype cannot supply a
  // decision the object does not carry. The copy is extension code's own read:
  // a throwing getter or an ownKeys trap is a refusal by name, not a stack out
  // of the door that exists to make the decision readable.
  let own;
  try {
    own = { ...decided };
  } catch (error) {
    refuse('bad_decision', `a decision could not be read: ${errorText(error)}`);
  }
  if (!isVerdict(own.verdict)) refuse('unknown_verdict', show(own.verdict));
  if (!isAction(own.action)) refuse('unknown_action', show(own.action));
  if (typeof own.reason !== 'string' || own.reason.length === 0) {
    refuse('bad_decision', 'a decision needs a named reason, and a reason is a string');
  }
  if (own.key != null && (typeof own.key !== 'string' || own.key.length === 0)) {
    refuse('bad_decision', `a decision key is a non-empty string or nothing, got ${typeof own.key === 'string' ? JSON.stringify(own.key) : show(own.key)}`);
  }
  let extra = own.extra;
  if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
    try {
      extra = { ...extra };
    } catch (error) {
      refuse('bad_decision', `a decision extra could not be read: ${errorText(error)}`);
    }
    own.extra = extra;
  }
  const mode = extra && typeof extra === 'object' && !Array.isArray(extra) ? extra.mergeMode : undefined;
  if (mode !== undefined && !MERGE_MODES.includes(mode)) {
    refuse('bad_decision', `a merge mode is ${MERGE_MODES.join(' or ')}, got ${show(mode)}`);
  }
  // Frozen here, not where it is built, because this is the door every decider
  // crosses. The harness hands the decision to the afterDecide hooks, and a
  // hook that may only observe must not be able to change the action, the
  // reason, or the merge mode nested in extra: the first two are the receipt
  // and the third is the effect.
  return deepFreeze(own);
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
  // A receipt is evidence, so the nested blocks are copies too. Freezing only
  // the row left `attribution.consumer` and an outcome's rendering writable
  // after the receipt was returned, which is a record that can be relabelled
  // without touching the row it belongs to.
  return Object.freeze({
    pipe,
    event: event.id,
    key: event.key ?? null,
    class: event.class,
    attribution: attribution === null ? null : copyFrozen(attribution),
    verdict: decided.verdict,
    action: decided.action,
    reason: decided.reason,
    outcome: outcome === null ? null : copyFrozen(outcome),
    at,
  });
}

// An event is input, and input is read only. The record names the event - its
// id, its key, its class - and the effect is built from it, so an event a hook
// or a pack can still write to is a record that can be rewritten after it was
// made. That is the one thing the frame promises cannot happen, and a return
// value was the only door it was watching. The walk is iterative so a deep
// payload cannot overflow the stack, and it has no depth cut because a nested
// value the walk stopped short of is still writable.
export function deepFreeze(value, depth = Infinity, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object' || depth === 0) return value;
  const stack = [{ node: value, remaining: depth }];
  while (stack.length > 0) {
    const { node, remaining } = stack.pop();
    if (node === null || typeof node !== 'object' || remaining === 0 || seen.has(node)) continue;
    seen.add(node);
    // Object.freeze throws on a typed array with elements, so an event payload
    // that is one used to escape normalize as a TypeError. A payload is JSON and
    // JSON has no typed array, so the refusal is the honest answer.
    if (ArrayBuffer.isView(node)) {
      refuse('bad_event', 'a typed array cannot be frozen, and a payload is a JSON value');
    }
    let keys;
    try {
      keys = Object.keys(node);
    } catch (error) {
      refuse('bad_event', `a value the frame freezes could not be read: ${errorText(error)}`);
    }
    for (const key of keys) {
      let child;
      try {
        child = node[key];
      } catch (error) {
        refuse('bad_event', `a value the frame freezes could not be read: ${errorText(error)}`);
      }
      if (child !== null && typeof child === 'object') stack.push({ node: child, remaining: remaining - 1 });
    }
    try {
      Object.freeze(node);
    } catch (error) {
      refuse('bad_event', `a value the frame freezes could not be frozen: ${errorText(error)}`);
    }
  }
  return value;
}

export function isNonVerdict(verdict) {
  return NON_VERDICT.has(verdict);
}
