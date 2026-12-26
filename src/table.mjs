import { decision } from './contract.mjs';
import { copyFrozen } from './copy.mjs';
import { refuse, show } from './refusals.mjs';

// A pack whose logic is data. The conformance cases need one, because a case
// that names a JavaScript module can only be run by an engine that can import
// JavaScript, and a contract proven by one language is a description of that
// language. A table is small enough that a port reproduces it exactly, which is
// what makes the same case file a fair test of a second implementation.
//
// The table is deliberately not a query language. A `when` field is a name and
// a primitive, so matching is equality and nothing else; a richer predicate
// would be a language, and a language is what a port would get wrong.

function assertPrimitive(field, value) {
  const kind = typeof value;
  if (kind === 'string' || kind === 'number' || kind === 'boolean' || value === null) return;
  refuse('bad_manifest', `rule for ${field} matches on ${kind}, and a table matches on equality only`);
}

// A `when` is a map of field to primitive. `typeof [] === 'object'` let an
// array through, and `Object.entries([])` is empty, so a rule written as
// `"when": []` matched every event and shadowed the fallback the loader
// requires. A `when` that names no field is the same mistake written as `{}`.
function assertWhen(label, when) {
  if (!when || typeof when !== 'object' || Array.isArray(when)) {
    refuse('bad_manifest', `${label} must be an object of field to primitive`);
  }
  const fields = Object.entries(when);
  if (fields.length === 0) {
    refuse('bad_manifest', `${label} names no field, so it would match every event and the fallback would be dead`);
  }
  for (const [field, value] of fields) assertPrimitive(field, value);
}

function matches(when, event) {
  return Object.entries(when).every(([field, value]) => {
    assertPrimitive(field, value);
    return event[field] === value;
  });
}

// The fallback is required rather than defaulted, because the default would be
// the engine's policy and not the author's. A table that says nothing about the
// events it has no rule for is a table that forwards everything it forgot, and
// the receipt would carry the engine's words instead of the author's. One line
// per table buys a default somebody chose.
const assertAnswer = (label, answer) => {
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) {
    refuse('bad_manifest', `${label} is an object`);
  }
  let own;
  try {
    own = { ...answer };
  } catch (error) {
    refuse('bad_manifest', `${label} could not be read: ${show(error)}`);
  }
  for (const field of ['verdict', 'action', 'reason']) {
    if (typeof own[field] !== 'string' || own[field].length === 0) {
      refuse('bad_manifest', `${label}.${field} must be a non-empty string`);
    }
  }
  if (own.key !== undefined && own.key !== null && (typeof own.key !== 'string' || own.key.length === 0)) {
    refuse('bad_manifest', `${label}.key must be a non-empty string or null`);
  }
  if (own.extra !== undefined && own.extra !== null) {
    if (typeof own.extra !== 'object' || Array.isArray(own.extra)) {
      refuse('bad_manifest', `${label}.extra must be an object or null`);
    }
    let extra;
    try {
      extra = { ...own.extra };
    } catch (error) {
      refuse('bad_manifest', `${label}.extra could not be read: ${show(error)}`);
    }
    own.extra = extra;
    const mode = extra.mergeMode;
    if (mode !== undefined && mode !== null && mode !== 'coalesce' && mode !== 'squash') {
      refuse('bad_manifest', `${label}.extra.mergeMode is coalesce or squash, got ${show(mode)}`);
    }
  }
  return copyFrozen(own);
};

export function packFromTable(declaration) {
  if (!declaration || typeof declaration !== 'object' || Array.isArray(declaration)) {
    refuse('bad_manifest', 'a table pack is an object carrying an id, rules and a fallback');
  }
  let own;
  try {
    own = { ...declaration };
  } catch (error) {
    refuse('bad_manifest', `a table declaration could not be read: ${show(error)}`);
  }
  const { id, title = null, properties = [], rules, fallback: rawFallback } = own;
  if (!Array.isArray(properties)) refuse('bad_manifest', `${id}: properties must be an array`);
  if (typeof id !== 'string' || id.length === 0) refuse('bad_manifest', 'a table pack needs an id');
  if (!Array.isArray(rules)) refuse('bad_manifest', `${id}: rules must be an array`);
  if (!rawFallback || typeof rawFallback !== 'object' || Array.isArray(rawFallback)) {
    refuse('bad_manifest', `${id}: a table must carry a fallback for the events no rule matches`);
  }
  const fallback = assertAnswer(`${id}: fallback`, rawFallback);
  const compiled = [];

  for (const [index, rawRule] of rules.entries()) {
    if (!rawRule || typeof rawRule !== 'object' || Array.isArray(rawRule)) {
      refuse('bad_manifest', `${id}: rule ${index} is not an object`);
    }
    let rule;
    try {
      rule = { ...rawRule };
    } catch (error) {
      refuse('bad_manifest', `${id}: rule ${index} could not be read: ${show(error)}`);
    }
    // A `when` is a nested object in extension data, so it is copied once
    // before the frame reads its fields. A getter that throws is a manifest,
    // not an engine TypeError.
    let when;
    try {
      when = copyFrozen(rule.when);
    } catch (error) {
      refuse('bad_manifest', `${id}: rule ${index} when could not be read: ${show(error)}`);
    }
    assertWhen(`${id}: rule ${index} when`, when);
    const hasThen = rule.then !== undefined;
    const hasRefuse = rule.refuse !== undefined;
    if (hasThen === hasRefuse) {
      refuse('bad_manifest', `${id}: rule ${index} must carry exactly one of then or refuse`);
    }
    // A code is a name, and `typeof` alone accepts the empty string, which
    // `decide` then reads as "no refusal" - the one shape a validated table
    // could still crash on.
    if (hasRefuse && (typeof rule.refuse !== 'string' || rule.refuse.length === 0)) {
      refuse('bad_manifest', `${id}: rule ${index} refuse must be a code`);
    }
    if (rule.reason !== undefined && (typeof rule.reason !== 'string' || rule.reason.length === 0)) {
      refuse('bad_manifest', `${id}: rule ${index} reason must be a non-empty string`);
    }
    compiled.push({
      when,
      refuse: rule.refuse,
      reason: rule.reason,
      then: hasThen ? assertAnswer(`${id}: rule ${index} then`, rule.then) : null,
    });
  }

  return Object.freeze({
    id,
    title,
    // A caller may keep the declaration it loaded, so the property list and
    // every answer are copies. A later mutation of the manifest must not change
    // the decision a loaded pack makes.
    properties: copyFrozen(properties),
    appliesTo: () => true,
    decide(context = {}) {
      if (!context || typeof context !== 'object' || Array.isArray(context) || !context.event || typeof context.event !== 'object' || Array.isArray(context.event)) {
        refuse('bad_event', `${id}: a table decides an event object`);
      }
      const { event } = context;
      let fields;
      try {
        fields = copyFrozen(event);
      } catch (error) {
        refuse('bad_event', `${id}: an event could not be read: ${show(error)}`);
      }
      for (const rule of compiled) {
        if (!matches(rule.when, fields)) continue;
        // Presence, not truthiness: the loader refuses an empty code, so this
        // branch is about whether the rule refuses at all.
        if (rule.refuse !== undefined) {
          const id = typeof fields.id === 'string' ? fields.id : show(fields.id ?? 'an event');
          refuse(rule.refuse, `${id}: ${rule.reason ?? 'refused by a table rule'}`);
        }
        return decision({
          verdict: rule.then.verdict,
          action: rule.then.action,
          reason: rule.then.reason,
          key: rule.then.key ?? null,
          extra: rule.then.extra ?? null,
        });
      }
      return decision({
        verdict: fallback.verdict,
        action: fallback.action,
        reason: fallback.reason,
        key: fallback.key ?? null,
        extra: fallback.extra ?? null,
      });
    },
  });
}
