import { decision } from './contract.mjs';
import { refuse } from './refusals.mjs';

// A pack whose logic is data. The conformance cases need one, because a case
// that names a JavaScript module can only be run by an engine that can import
// JavaScript, and a contract proven by one language is a description of that
// language. A table is small enough that a port reproduces it exactly, which is
// what makes the same case file a fair test of a second implementation.
//
// The table is deliberately not a query language. A `when` field is a name and
// a primitive, so matching is equality and nothing else; a richer predicate
// would be a language, and a language is what a port would get wrong.

const FALLBACK = Object.freeze({ verdict: 'HELD', action: 'forward', reason: 'no rule matched' });

function assertPrimitive(field, value) {
  const kind = typeof value;
  if (kind === 'string' || kind === 'number' || kind === 'boolean' || value === null) return;
  refuse('bad_manifest', `rule for ${field} matches on ${kind}, and a table matches on equality only`);
}

function matches(when, event) {
  return Object.entries(when).every(([field, value]) => {
    assertPrimitive(field, value);
    return event[field] === value;
  });
}

export function packFromTable({ id, title = null, properties = [], rules }) {
  if (typeof id !== 'string' || id.length === 0) refuse('bad_manifest', 'a table pack needs an id');
  if (!Array.isArray(rules)) refuse('bad_manifest', `${id}: rules must be an array`);

  for (const [index, rule] of rules.entries()) {
    if (!rule || typeof rule !== 'object') refuse('bad_manifest', `${id}: rule ${index} is not an object`);
    if (!rule.when || typeof rule.when !== 'object') refuse('bad_manifest', `${id}: rule ${index} has no when`);
    const hasThen = rule.then !== undefined;
    const hasRefuse = rule.refuse !== undefined;
    if (hasThen === hasRefuse) {
      refuse('bad_manifest', `${id}: rule ${index} must carry exactly one of then or refuse`);
    }
    if (hasRefuse && typeof rule.refuse !== 'string') {
      refuse('bad_manifest', `${id}: rule ${index} refuse must be a code`);
    }
    if (hasThen) {
      for (const field of ['verdict', 'action', 'reason']) {
        if (typeof rule.then?.[field] !== 'string' || rule.then[field].length === 0) {
          refuse('bad_manifest', `${id}: rule ${index} then.${field} must be a non-empty string`);
        }
      }
    }
  }

  return {
    id,
    title,
    properties,
    appliesTo: () => true,
    decide({ event }) {
      for (const rule of rules) {
        if (!matches(rule.when, event)) continue;
        if (rule.refuse) refuse(rule.refuse, `${event.id}: ${rule.reason ?? 'refused by a table rule'}`);
        return decision({
          verdict: rule.then.verdict,
          action: rule.then.action,
          reason: rule.then.reason,
          key: rule.then.key ?? null,
          extra: rule.then.extra ?? null,
        });
      }
      return decision(FALLBACK);
    },
  };
}
