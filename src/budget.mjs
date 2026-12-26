import { assertOptions, errorText, refuse, show } from './refusals.mjs';

// A limit is counted against something, and that something is the subject. A
// token, a channel, an account, an address: the forge counts per credential and
// the service counts per conversation, and a gate that keeps one number for all
// of them is a gate that is either unfair to the quiet client or generous to the
// loud one. So the budget is a table, keyed by subject, and every subject spends
// from its own row.
//
// The classifier names the KIND (it knows what a service counts) and, when the
// route says so, the VALUE. The caller supplies the credential, because only the
// caller holds it: a gate that derived a token from a payload would be a gate
// that logs secrets. So `subject()` may return `{ kind: 'token', value: null }`,
// which means "this is a per-credential limit, and the credential is yours".

export const SUBJECT = Object.freeze({
  TOKEN: 'token',
  CHANNEL: 'channel',
  ACCOUNT: 'account',
  ADDRESS: 'address',
  SESSION: 'session',
});

export const SUBJECTS = Object.freeze(Object.values(SUBJECT));

/**
 * The table key for a subject, or null when the value is the caller's to supply.
 *
 * @param {{kind?: string, value?: string|null}} subject
 * @returns {string|null}
 */
export function subjectKey(subject) {
  if (!subject || typeof subject !== 'object' || Array.isArray(subject)) refuse('bad_event', 'a subject is an object');
  let own;
  try {
    own = { ...subject };
  } catch (error) {
    refuse('bad_event', `a subject could not be read: ${errorText(error)}`);
  }
  const { kind, value = null } = own;
  if (!SUBJECTS.includes(kind)) {
    refuse('bad_event', `subject kind must be one of ${SUBJECTS.join(', ')}, got ${show(kind)}`);
  }
  if (value === null) return null;
  if (typeof value !== 'string' || value.length === 0) {
    refuse('bad_event', 'a subject value must be a non-empty string, or null for the caller to supply');
  }
  return `${kind}:${value}`;
}

/**
 * One budget per subject, created on demand.
 *
 * The table is capped, because a subject is a caller-supplied string and an
 * uncapped map keyed by caller-supplied strings is a memory leak with a
 * rate-limit costume. The cap is a refusal, not an eviction: silently forgetting
 * a subject's spend is how a limit stops being a limit.
 *
 * @param {{limit: number, windowMs?: number, maxSubjects?: number}} options
 */
export function createSubjectBudgets(options = {}) {
  const { limit, windowMs = 60_000, maxSubjects = 64 } = assertOptions(options, 'createSubjectBudgets');
  if (!Number.isInteger(limit) || limit < 0) {
    refuse('bad_event', `budget limit must be a non-negative integer, got ${show(limit)}`);
  }
  if (!Number.isInteger(windowMs) || windowMs <= 0) {
    refuse('bad_event', `windowMs must be a positive integer, got ${show(windowMs)}`);
  }
  if (!Number.isInteger(maxSubjects) || maxSubjects < 1) {
    refuse('bad_event', `maxSubjects must be a positive integer, got ${show(maxSubjects)}`);
  }

  const rows = new Map();
  const row = (subject) => {
    let own;
    try {
      own = { ...subject };
    } catch (error) {
      refuse('bad_event', `a subject could not be read: ${errorText(error)}`);
    }
    const key = subjectKey(own);
    if (key === null) {
      refuse('bad_event', 'a budget needs the subject value: pass the credential or channel you are spending from');
    }
    let entry = rows.get(key);
    if (!entry) {
      if (rows.size >= maxSubjects) {
        refuse('budget_exhausted', `the subject table holds ${maxSubjects} rows; ${key} would grow it without bound`);
      }
      entry = { key, kind: own.kind, spent: 0 };
      rows.set(key, entry);
    }
    return entry;
  };

  return Object.freeze({
    limit,
    windowMs,
    maxSubjects,
    get size() {
      return rows.size;
    },
    /** Spend `n` from this subject's row. False means the row is full, not broken. */
    spend(subject, n = 1) {
      if (!Number.isInteger(n) || n < 1) refuse('bad_spend', `a spend is a positive whole number of calls, got ${show(n)}`);
      const entry = row(subject);
      if (entry.spent + n > limit) return false;
      entry.spent += n;
      return true;
    },
    /**
     * Record a call that already happened. Unlike spend, a record may take a
     * row past its limit: the forge answered, so the call is a fact and a count
     * that refuses the fact is a count that lies. This is for after-the-fact
     * accounting, never for a pre-flight decision.
     */
    record(subject, n = 1) {
      if (!Number.isInteger(n) || n < 1) refuse('bad_spend', `a record is a positive whole number of calls, got ${show(n)}`);
      const entry = row(subject);
      entry.spent += n;
      return entry.spent;
    },
    /** What a subject has spent, without creating a row for it. */
    peek(subject) {
      const key = subjectKey(subject);
      const entry = key === null ? null : rows.get(key);
      const spent = entry ? entry.spent : 0;
      return { key, spent, remaining: limit - spent, exhausted: spent >= limit };
    },
    /** A new window. The caller owns the clock; the table only holds the counts. */
    reset(subject) {
      const key = subjectKey(subject);
      // A null key is a subject whose value is the caller's to supply, not a
      // wildcard. Clearing every row was a quota refund hidden behind a missing
      // value, and the next spend started from zero.
      if (key === null) {
        refuse('bad_event', 'a budget reset needs the subject value: a null value does not clear every row');
      }
      rows.delete(key);
    },
    // A window boundary is a deliberate clear of every row, not a reset that
    // forgot its subject. The named method keeps the two apart.
    resetAll() {
      rows.clear();
      return true;
    },
    subjects() {
      return [...rows.values()].map((entry) => Object.freeze({ ...entry }));
    },
  });
}
