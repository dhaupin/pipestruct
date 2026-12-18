import { refuse } from './refusals.mjs';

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

export function decision({ verdict, action, reason, key = null, extra = null }) {
  if (!isVerdict(verdict)) refuse('unknown_verdict', String(verdict));
  if (!isAction(action)) refuse('unknown_action', String(action));
  if (typeof reason !== 'string' || reason.length === 0) {
    refuse('bad_event', 'a decision needs a named reason');
  }
  return Object.freeze({ verdict, action, reason, key, extra });
}

export function receipt({ pipe, event, decided, outcome = null, at = 0, attribution = null }) {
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

export function isNonVerdict(verdict) {
  return NON_VERDICT.has(verdict);
}
