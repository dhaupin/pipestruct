import { OP_CLASS, OP_CLASSES } from './contract.mjs';
import { SUBJECT, SUBJECTS } from './budget.mjs';
import { errorText, isRefusal, refuse, show } from './refusals.mjs';

// A classifier answers one question about an operation: what is the identity
// of this write? Everything the gate does follows from the answer.
//
//   read         no identity, no effect, so repeating it is free
//   serial       a fresh identity every call, so every call is an artifact
//   coalescible  one identity, last write wins
//   squashable   one identity, the effects union
//
// That is not a fact about GitHub. It is a fact about writes, and every
// service has the same four shapes somewhere. What differs is where the
// identity comes from, and that is what a provider supplies as data:
//
//   inferred  the route names the write (PATCH /issues/7 is issue 7)
//   declared  the client names the write (an Idempotency-Key header)
//   derived   the payload names the write (a GraphQL input id)
//
// The engine below is the clay: a provider is a list of rules, and anyone can
// add one without touching this file. The teeth are the invariants those rules
// cannot break, all of them in the direction of losing a write:
//
//   - the default for an unrecognised write is serial, and it is not
//     configurable, because a slow write is a latency problem and a dropped
//     write is lost data;
//   - a rule that merges must name where its identity comes from and how to
//     build the key, because "coalescible" without a key is a wish;
//   - a rule may only classify a write method, so a classifier cannot claim a
//     read costs something;
//   - a stateful regex is refused, because a rule that answers differently on
//     the second call is not a rule.

export const IDENTITY = Object.freeze({
  DECLARED: 'declared',
  INFERRED: 'inferred',
  DERIVED: 'derived',
});

const IDENTITIES = Object.freeze(Object.values(IDENTITY));
const MERGING = new Set([OP_CLASS.COALESCIBLE, OP_CLASS.SQUASHABLE]);
const WRITE_METHODS = Object.freeze(['POST', 'PATCH', 'PUT', 'DELETE']);
const DEFAULT_SERIAL = 'unrecognised write, so it is never dropped';


// A provider is data, and its predicates and key builders are functions in
// that data. A function that throws is the provider's mistake, not an engine
// stack, so every call into one crosses this guard.
function providerCall(label, fn, args) {
  try {
    return fn(...args);
  } catch (error) {
    if (isRefusal(error)) throw error;
    refuse('bad_event', `${label}: ${errorText(error)}`);
  }
}
function weightOf(rule, match, query, operation) {
  if (rule.weight === null) return 1;
  const value = typeof rule.weight === 'function'
    ? providerCall(`weight for ${rule.why}`, rule.weight, [match, query, operation])
    : rule.weight;
  if (!Number.isInteger(value) || value < 1) {
    refuse('bad_event', `weight for ${rule.why} is ${show(value)}, and a weight is a positive integer`);
  }
  return value;
}

// What this rule spends from, as data. The value is the caller's; the kind and
// the reason are the provider's, because only the provider knows whether its
// limit is counted per token, per account, per address or per session.
function assertSubjectSpec(spec, id, verb) {
  if (spec === null || spec === undefined) return null;
  if (typeof spec !== 'object' || Array.isArray(spec)) refuse('bad_manifest', `${id} ${verb} a subject that is not an object`);
  const own = { ...spec };
  if (!SUBJECTS.includes(own.kind)) {
    refuse('bad_manifest', `${id} counts per ${String(own.kind)}, which is not one of ${SUBJECTS.join(', ')}`);
  }
  if (own.from !== undefined && typeof own.from !== 'function') {
    refuse('bad_manifest', `${id} ${verb} a subject from that is not a function`);
  }
  return own;
}

function subjectOf(spec) {
  if (spec === null || spec === undefined) return null;
  return Object.freeze({ kind: spec.kind, why: spec.why ?? `counted per ${spec.kind}` });
}

// A registry will not take a second copy of a version, so a plan that carries
// two of them is a caller bug that the registry answers with a refusal and an
// account flag. The key is what makes the version the same version.
function immutableOf(rule, match, query, operation) {
  if (rule.immutableKey === null || rule.immutableKey === undefined) return null;
  const key = providerCall(`immutable key for ${rule.why}`, rule.immutableKey, [match, query, operation]);
  if (typeof key !== 'string' || key.length === 0) {
    refuse('bad_event', `immutable key for ${rule.why} is ${show(key)}, and it must be a non-empty string`);
  }
  return key;
}

// A path cannot carry a tab, a newline, a carriage return, a form feed, a
// vertical tab or a NUL, so a pattern that matches one matches nothing at all.
// A rule that can never fire is not a rule: it compiled, it never applied, and
// the write it named fell to the default with none of its policy. `\/` and `\-`
// are the escapes a path pattern wants; `\r` is a carriage return.
const CONTROL_ESCAPES = new Set(['r', 'n', 't', 'f', 'v', '0']);
const CONTROL_CODES = new Set([0x7f]);

function assertPrintablePattern(where, pattern) {
  const source = pattern.source;
  const control = (escape) => refuse('bad_manifest', `${where} matches a control character (${escape}) in a path, which a path cannot carry, so the rule would never fire`);
  const hex = (text) => (/^[0-9a-fA-F]+$/.test(text) ? parseInt(text, 16) : null);
  const isControl = (code) => code !== null && (code < 0x20 || CONTROL_CODES.has(code));

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f) control(`U+${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
    if (char !== '\\') continue;
    const next = source[i + 1];
    if (next === '\\') {
      i += 1;
      continue;
    }
    if (CONTROL_ESCAPES.has(next)) control(`\\${next}`);
    if (next === 'x') {
      const code = hex(source.slice(i + 2, i + 4));
      if (isControl(code)) control(source.slice(i, i + 4));
    } else if (next === 'u') {
      const braced = source[i + 2] === '{';
      const end = braced ? source.indexOf('}', i) : i + 6;
      const text = braced ? source.slice(i + 3, end) : source.slice(i + 2, i + 6);
      if (isControl(hex(text))) control(source.slice(i, braced ? end + 1 : i + 6));
    }
  }
}

function compileRule(id, rule, index) {
  const where = `${id} rule ${index}`;
  if (!rule || typeof rule !== 'object') refuse('bad_manifest', `${where} is not a rule`);

  const methods = Array.isArray(rule.methods) ? rule.methods.map((method) => String(method).toUpperCase()) : [];
  if (methods.length === 0) refuse('bad_manifest', `${where} names no methods`);
  for (const method of methods) {
    if (!WRITE_METHODS.includes(method)) {
      refuse('bad_manifest', `${where} classifies ${method}, which is not a write`);
    }
  }

  if (!(rule.pattern instanceof RegExp)) refuse('bad_manifest', `${where} has no pattern`);
  if (rule.pattern.global || rule.pattern.sticky) {
    refuse('bad_manifest', `${where} uses a stateful regex, so it would answer differently on the second call`);
  }
  assertPrintablePattern(where, rule.pattern);
  if (!OP_CLASSES.includes(rule.class)) refuse('bad_manifest', `${where} has class ${show(rule.class)}`);
  if (typeof rule.why !== 'string' || rule.why.length === 0) refuse('bad_manifest', `${where} does not say why`);

  // A weight is what one call costs in the subject's own units. A forge charges
  // a call; an agent API charges tokens or inputs, and a budget that counts
  // calls lets one request spend a day's allowance. The default is 1, so a
  // provider that never mentions weight is unchanged.
  if (rule.weight !== undefined && typeof rule.weight !== 'function') {
    if (!Number.isInteger(rule.weight) || rule.weight < 1) {
      refuse('bad_manifest', `${where} has weight ${show(rule.weight)}, and a weight is a positive integer or a function`);
    }
  }

  // Abort is a stronger promise than coalescing: the loser is not merely
  // ignored, it is cancelled. Only a coalescible rule may ask for it, because
  // last-write-wins is the only class where a loser exists at all.
  if (rule.abort !== undefined && typeof rule.abort !== 'boolean') {
    refuse('bad_manifest', `${where} has abort ${show(rule.abort)}, and abort is true or false`);
  }
  if (rule.abort === true && rule.class !== OP_CLASS.COALESCIBLE) {
    refuse('bad_manifest', `${where} asks to abort a ${rule.class} write, and only a coalescible write has a loser to cancel`);
  }

  // A rule's method and pattern say "this route"; `when` says "this operation".
  // A chat completion is one turn only when the caller names the conversation,
  // so a provider needs a predicate, not a second route. A non-function is a
  // manifest bug, and a result other than `true` falls through to the next rule.
  if (rule.when !== undefined && typeof rule.when !== 'function') {
    refuse('bad_manifest', `${where} has a when that is not a function`);
  }

  if (MERGING.has(rule.class)) {
    if (!IDENTITIES.includes(rule.identity)) {
      refuse('schema_violation', `${where} merges without naming where the identity comes from`);
    }
    if (typeof rule.key !== 'function') {
      refuse('schema_violation', `${where} merges without a key`);
    }
  }

  return Object.freeze({
    methods: Object.freeze(methods),
    pattern: rule.pattern,
    class: rule.class,
    identity: rule.identity ?? null,
    key: rule.key ?? null,
    when: rule.when ?? null,
    weight: rule.weight ?? null,
    weighed: rule.weight !== undefined,
    abort: rule.abort ?? false,
    why: rule.why,
  });
}

function verdict({ opClass, why, key = null, identity = null, weight = 1, weighed = false, abort = false, subject = null, immutableKey = null }) {
  return Object.freeze({
    class: opClass,
    key,
    identity,
    weight,
    weighed,
    abort,
    subject,
    immutableKey,
    // A merging write is safe to repeat because the repeat is the same write.
    // An artifact is not, unless the client named it, and a read always is.
    retrySafe: opClass === OP_CLASS.READ || MERGING.has(opClass) || identity === IDENTITY.DECLARED,
    why,
  });
}

/**
 * Build a classifier from a provider manifest. The manifest is data: a list of
 * rules, the methods that are reads, and optionally a way for a client to name
 * its own write.
 *
 * @param {{id: string, rules: Array<object>, reads?: string[], declaredKey?: Function}} manifest
 */
function operationOf(operation, verb) {
  if (operation === null || operation === undefined) return {};
  if (typeof operation !== 'object' || Array.isArray(operation)) {
    refuse('bad_event', `${verb} needs an operation object`);
  }
  try {
    return { ...operation };
  } catch (error) {
    refuse('bad_event', `${verb} operation could not be read: ${show(error)}`);
  }
}

export function createClassifier(manifest = {}) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) refuse('bad_manifest', 'a classifier is an object');
  let provider;
  try {
    provider = { ...manifest };
  } catch (error) {
    refuse('bad_manifest', `a classifier manifest could not be read: ${show(error)}`);
  }
  const { id, rules, reads = ['GET', 'HEAD'], declaredKey = null } = provider;
  if (typeof id !== 'string' || id.length === 0) refuse('bad_manifest', 'a classifier needs an id');
  if (!Array.isArray(rules)) refuse('bad_manifest', `${id} needs a rules array`);
  // `reads` is a list of methods, and a string is iterable: `reads: 'GET'`
  // reached `.map` and left a TypeError out of a manifest that exists to be
  // refused. A non-string entry is the same mistake in a list.
  if (!Array.isArray(reads)) refuse('bad_manifest', `${id} reads must be a list of methods`);
  for (const method of reads) {
    if (typeof method !== 'string' || method.length === 0) {
      refuse('bad_manifest', `${id} reads names ${show(method)}, and a read is a method name`);
    }
    if (WRITE_METHODS.includes(method.toUpperCase())) {
      refuse('bad_manifest', `${id} reads names ${method}, and a write is not free`);
    }
  }
  if (declaredKey !== null && typeof declaredKey !== 'function') {
    refuse('bad_manifest', `${id} declares a declaredKey that is not a function`);
  }
  if (typeof provider.backoff !== 'undefined' && typeof provider.backoff !== 'function') {
    refuse('bad_manifest', `${id} has a backoff that is not a function`);
  }
  // A subject is what the service counts: the credential, the channel, the
  // account. The engine knows the vocabulary; the provider says which one it
  // uses, and may read a value off the route when the route carries it. The
  // credential itself is never derived here - that belongs to the caller.
  // A subject may be declared once for the provider or per rule, because a
  // provider can be several services at once: npm counts per token, PyPI per
  // account and a container registry per address, and all three publish.
  const subjectSpec = assertSubjectSpec(provider.subject ?? null, id, 'declares');
  const ruleSubject = (rule, index) => assertSubjectSpec(rule.subject ?? null, id, `rule ${index + 1} declares`);

  const compiled = rules.map((rawRule, index) => {
    if (!rawRule || typeof rawRule !== 'object' || Array.isArray(rawRule)) {
      refuse('bad_manifest', `${id} rule ${index + 1} is not an object`);
    }
    let rule;
    try {
      rule = { ...rawRule };
    } catch (error) {
      refuse('bad_manifest', `${id} rule ${index + 1} could not be read: ${errorText(error)}`);
    }
    const base = compileRule(id, rule, index);
    if (rule.immutableKey !== undefined && base.class !== OP_CLASS.SERIAL) {
      refuse('bad_manifest', `${id} rule ${index + 1} declares an immutableKey on a ${base.class} rule, and only a serial write is immutable`);
    }
    if (rule.immutableKey !== undefined && typeof rule.immutableKey !== 'function') {
      refuse('bad_manifest', `${id} rule ${index + 1} declares an immutableKey that is not a function`);
    }
    return { ...base, subject: ruleSubject(rule, index), immutableKey: rule.immutableKey ?? null };
  });
  const readSet = new Set(reads.map((method) => String(method).toUpperCase()));
  const backoff = provider.backoff ?? backoffFromHeaders;

  // The rule that answers an operation is chosen by method, route and `when`.
  // `classify` and `subject` both read this one selector: the subject a call
  // spends from must be the subject of the rule that actually classified it,
  // not the first rule that happened to match the route. A route can carry two
  // rules for two operations, and picking by route alone charged one
  // conversation's limit to another.
  const select = (verb, route, query, operation) => {
    for (const rule of compiled) {
      if (!rule.methods.includes(verb)) continue;
      const match = rule.pattern.exec(route);
      if (!match) continue;
      if (rule.when && providerCall(`when for ${rule.why}`, rule.when, [match, query, operation]) !== true) continue;
      return { rule, match };
    }
    return null;
  };

  function classify(operation = {}) {
    const { method = 'GET', path = '/' } = operationOf(operation, 'classify');
    if (typeof method !== 'string' || typeof path !== 'string') {
      refuse('bad_event', 'classify needs a string method and path');
    }
    const verb = method.toUpperCase();
    const [route, search = ''] = path.split('?');
    const query = Object.fromEntries(new URLSearchParams(search));

    if (readSet.has(verb)) {
      return verdict({ opClass: OP_CLASS.READ, why: 'a read, and a conditional request costs no quota' });
    }
    if (!WRITE_METHODS.includes(verb)) refuse('bad_event', `${verb} is not a write`);

    // A client that names its own write makes an artifact repeatable. That does
    // not merge it: the name says "this is the same request", not "this is the
    // newer one", so the class stays serial and only retry safety changes.
    const named = declaredKey ? providerCall(`${id} declaredKey`, declaredKey, [operation]) : null;
    const namedKey = typeof named === 'string' && named.length > 0 ? `idem:${named}` : null;
    const namedVerdict = (why, weight = 1, weighed = false) => verdict({
      opClass: OP_CLASS.SERIAL,
      why: `${why}, and the client named this write, so a repeat is the same write`,
      key: namedKey,
      identity: IDENTITY.DECLARED,
      weight,
      weighed,
    });

    const selected = select(verb, route, query, operation);
    if (selected) {
      const { rule, match } = selected;
      const facts = {
        subject: subjectOf(rule.subject ?? subjectSpec),
        immutableKey: immutableOf(rule, match, query, operation),
      };
      if (rule.class === OP_CLASS.SERIAL && namedKey !== null) {
        // A named write is still the same operation, so it keeps the weight
        // its rule declared. The declared key changes repeat safety, not what
        // the call costs.
        return { ...namedVerdict(rule.why, weightOf(rule, match, query, operation), rule.weighed), ...facts };
      }
      return verdict({
        opClass: rule.class,
        why: rule.why,
        key: rule.key ? providerCall(`key for ${rule.why}`, rule.key, [match, query, operation]) : null,
        identity: rule.identity,
        weight: weightOf(rule, match, query, operation),
        weighed: rule.weighed,
        abort: rule.abort ?? false,
        ...facts,
      });
    }

    if (namedKey !== null) return namedVerdict(DEFAULT_SERIAL);
    return verdict({ opClass: OP_CLASS.SERIAL, why: DEFAULT_SERIAL });
  }

  // What this operation spends from. A provider that names no subject gets the
  // safe reading: a per-credential limit, with the credential supplied by the
  // caller. That is the common case, and the wrong default (no budget at all)
  // is the one that lets a fleet exhaust a shared quota.
  function subject(operation = {}) {
    const { method = 'GET', path = '/' } = operationOf(operation, 'subject');
    if (typeof method !== 'string' || typeof path !== 'string') {
      refuse('bad_event', 'subject needs a string method and path');
    }
    const verb = method.toUpperCase();
    const [route, search = ''] = path.split('?');
    const query = Object.fromEntries(new URLSearchParams(search));
    if (!readSet.has(verb) && !WRITE_METHODS.includes(verb)) refuse('bad_event', `${verb} is not a write`);
    // The subject comes from the rule `classify` would choose, `when` included.
    const selected = select(verb, route, query, operation);
    const spec = selected?.rule.subject ?? subjectSpec;
    if (spec === null) {
      return Object.freeze({
        kind: SUBJECT.TOKEN,
        value: null,
        why: 'no subject declared, so the limit is counted against the credential',
      });
    }
    const value = spec.from ? providerCall(`${id} subject from`, spec.from, [operation]) : null;
    if (value !== null && value !== undefined && (typeof value !== 'string' || value.length === 0)) {
      refuse('bad_event', `${id} read subject ${show(value)} off the operation, and a subject is a non-empty string`);
    }
    return Object.freeze({
      kind: spec.kind,
      value: value ?? null,
      why: spec.why ?? `counted per ${spec.kind}`,
    });
  }

  function explain(operation = {}) {
    const { method = 'GET', path = '/' } = operationOf(operation, 'explain');
    const result = classify(operation);
    const keyName = typeof result.key === 'string' ? result.key : show(result.key);
    const where = result.key === null ? 'no key' : `key ${keyName}`;
    const repeat = result.retrySafe ? 'a repeat is safe' : 'a repeat is a second write';
    return `${String(method).toUpperCase()} ${String(path)} -> ${result.class} (${where}, ${repeat}): ${result.why}`;
  }

  return Object.freeze({ id, classify, subject, explain, backoff, rules: compiled.length });
}

// `retry-after` is either delta-seconds or an HTTP-date (RFC 9110), and a date
// is only read when it names a month. Date.parse is loose enough to accept
// `2015` as a year, and a reader that guessed at those would invent waits that
// no forge sent.
const MONTH = /(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/;

/**
 * The generic reader for a throttle. `retry-after` is standard, and the
 * `x-ratelimit-*` pair is the shape most forges use for a primary limit.
 *
 * @param {{status?: number, headers?: object}} response
 * @param {number} now Seconds since the epoch, injectable for tests.
 * @returns {number|null}
 */
export function backoffFromHeaders(response = {}, now = Math.floor(Date.now() / 1000)) {
  // A response is input, and a caller can hand a throttle reader a null. That
  // is "no throttle", not a TypeError out of the reader. The same holds for a
  // status, a header table or a clock that cannot be read: a transport is
  // extension code, and a reader that throws is a stack where the frame
  // promised a wait or nothing.
  if (!response || typeof response !== 'object') return null;
  let rawStatus;
  let headers;
  try {
    rawStatus = response.status;
    headers = response.headers;
  } catch {
    return null;
  }
  const status = typeof rawStatus === 'number'
    ? rawStatus
    : typeof rawStatus === 'string' && rawStatus.trim() !== ''
      ? Number(rawStatus)
      : NaN;
  if (status !== 403 && status !== 429 && status !== 503) return null;
  let entries;
  try {
    entries = headers && typeof headers === 'object' ? Object.entries(headers) : [];
  } catch {
    return null;
  }
  // A null prototype keeps a header named `__proto__` from becoming the table's
  // prototype and hiding the header that matters.
  const lower = Object.create(null);
  for (const [name, value] of entries) lower[String(name).toLowerCase()] = value;
  const pick = (name) => {
    const value = lower[name];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
  };
  const nowNumber = typeof now === 'number'
    ? now
    : typeof now === 'string' && now.trim() !== ''
      ? Number(now)
      : NaN;
  const seconds = Number.isFinite(nowNumber) ? nowNumber : Math.floor(Date.now() / 1000);

  const direct = pick('retry-after');
  if (direct !== null && /^\d+$/.test(direct.trim())) return Math.max(1, Number(direct.trim()));
  if (direct !== null && MONTH.test(direct)) {
    const at = Date.parse(direct);
    if (Number.isFinite(at)) return Math.max(1, Math.ceil((at - seconds * 1000) / 1000));
  }

  const remaining = pick('x-ratelimit-remaining');
  const reset = pick('x-ratelimit-reset');
  if (remaining === '0' && reset !== null && /^\d+$/.test(reset.trim())) {
    return Math.max(1, Number(reset.trim()) - seconds);
  }
  return null;
}
