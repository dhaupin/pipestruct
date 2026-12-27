import { githubRest } from '../../classifiers/github-rest.mjs';
import { backoffFromHeaders } from '../../src/classify.mjs';
import { SUBJECT, SUBJECTS } from '../../src/budget.mjs';
import { OP_CLASS, OP_CLASSES } from '../../src/contract.mjs';
import { assertOptions, errorText, isRefusal, payloadJson, refuse, show, UNSENDABLE } from '../../src/refusals.mjs';
import { copyFrozen } from '../../src/copy.mjs';
import { coalesce, deferEvent, jitter, pace, squash } from '../../src/levers.mjs';

// The two halves of the gate. `planWrites` decides which logical operations
// become which physical calls; `sendPlan` makes the calls and turns a throttle
// into a deferral. Between them they are the whole reason this connector
// exists: a brain may write per thought, and the forge only sees what its own
// limits allow.

/**
 * Turn a burst of logical operations into the calls the forge will actually
 * receive. Nothing is dropped: every input id is either in a call's `from`
 * list or named in `superseded`.
 *
 * @param {Array<{id: string, method: string, path: string, payload?: *, seq?: number}>} operations
 * @param {{intervalMs?: number, classifier?: {classify: Function}}} [options]
 * @returns {{calls: Array<object>, reads: Array<object>, superseded: string[]}}
 */
export function planWrites(operations, options = {}) {
  const { intervalMs = 1000, classifier = githubRest } = assertOptions(options, 'planWrites');
  if (!Array.isArray(operations)) refuse('bad_event', 'planWrites needs a list of operations');
  if (!Number.isInteger(intervalMs) || intervalMs < 0) {
    refuse('bad_event', `intervalMs must be a non-negative integer, got ${show(intervalMs)}`);
  }
  if (!classifier || typeof classifier.classify !== 'function') {
    refuse('bad_event', 'planWrites needs a classifier with classify()');
  }

  // One copy per subject object, not one per event: the same subject object is
  // handed to every operation a classifier recognizes, and a getter that
  // answered a different kind for the second read spent one plan from two rows.
  const subjectCopies = new WeakMap();
  const frozenSubject = (value) => {
    if (value === null || typeof value !== 'object') return value;
    if (subjectCopies.has(value)) return subjectCopies.get(value);
    const copy = copyFrozen(value);
    subjectCopies.set(value, copy);
    return copy;
  };
  const events = operations.map((operation, index) => {
    // The operation and the classifier's answer are copied once. A getter that
    // answered one id, method or class at the check and another in the event
    // used to make the plan classify one write and record a different one.
    let own;
    try {
      own = { ...operation };
    } catch (error) {
      refuse('bad_event', `an operation could not be read: ${errorText(error)}`);
    }
    if (!own || typeof own.id !== 'string' || own.id.length === 0) {
      refuse('bad_event', 'every operation needs an id');
    }
    if (typeof own.method !== 'string' || own.method.length === 0) {
      refuse('bad_event', `${own.id}: an operation needs a method`);
    }
    if (typeof own.path !== 'string' || own.path.length === 0) {
      refuse('bad_event', `${own.id}: an operation needs a path`);
    }
    if (UNSENDABLE.test(own.method) || UNSENDABLE.test(own.path)) {
      refuse('bad_event', `${own.id}: a method or path carrying a control character cannot become a request line`);
    }
    const seq = own.seq;
    if (seq !== undefined && seq !== null && !Number.isInteger(seq)) {
      refuse('bad_event', `${own.id}: a sequence is a whole number, got ${show(seq)}`);
    }
    // A payload is a JSON wire, so the call carries the parsed wire copy, not
    // the caller's object. A classifier or a transport that mutates the
    // payload used to change the receipt after `payloadJson` had already named
    // the bytes the plan was made from.
    const payloadJson = serialize(own.payload, own.id);
    let payload;
    try {
      payload = deepFreeze(JSON.parse(payloadJson));
    } catch (error) {
      if (isRefusal(error)) throw error;
      refuse('bad_event', `${own.id}: the payload could not be copied: ${errorText(error)}`);
    }
    own.payload = payload;
    let answer;
    try {
      answer = classifier.classify(own);
    } catch (error) {
      if (isRefusal(error)) throw error;
      refuse('bad_event', `${own.id}: the classifier could not read the operation: ${errorText(error)}`);
    }
    let classified;
    try {
      classified = { ...answer };
    } catch (error) {
      if (isRefusal(error)) throw error;
      refuse('bad_event', `${own.id}: the classifier answer could not be read: ${errorText(error)}`);
    }
    // A class outside the vocabulary falls through every branch below and the
    // operation vanishes from calls, reads and superseded alike. A plan that
    // loses a write is the failure this connector exists to prevent, so the
    // class is checked before it can route anywhere.
    if (!OP_CLASSES.includes(classified.class)) {
      refuse('bad_event', `${own.id}: the classifier returned class ${show(classified.class)}`);
    }
    const key = classified.key ?? null;
    if (key !== null && (typeof key !== 'string' || key.length === 0)) {
      refuse('bad_event', `${own.id}: a classifier key is a non-empty string or nothing`);
    }
    if (classified.weight !== undefined && (!Number.isInteger(classified.weight) || classified.weight < 1)) {
      refuse('bad_event', `${own.id}: a classifier weight is a positive whole number`);
    }
    if (classified.weighed !== undefined && typeof classified.weighed !== 'boolean') {
      refuse('bad_event', `${own.id}: a classifier weighed flag is a boolean`);
    }
    if (classified.abort !== undefined && typeof classified.abort !== 'boolean') {
      refuse('bad_event', `${own.id}: a classifier abort flag is a boolean`);
    }
    if (classified.subject !== undefined && classified.subject !== null
      && (typeof classified.subject !== 'object' || Array.isArray(classified.subject))) {
      refuse('bad_event', `${own.id}: a classifier subject is an object or null`);
    }
    // A subject is per-call data too. A getter that answered `token` for the
    // first call and `account` for the second spent one plan from two rows, so
    // the answer is copied before any call can read it.
    let subject;
    try {
      subject = frozenSubject(classified.subject ?? null);
    } catch (error) {
      if (isRefusal(error)) throw error;
      refuse('bad_event', `${own.id}: the subject could not be copied: ${errorText(error)}`);
    }
    return Object.freeze({
      id: own.id,
      seq: Number.isInteger(own.seq) ? own.seq : index,
      class: classified.class,
      key,
      why: classified.why,
      op: Object.freeze({ method: own.method.toUpperCase(), path: own.path }),
      payload,
      payloadJson,
      weight: classified.weight ?? 1,
      weighed: classified.weighed === true,
      abort: classified.abort ?? false,
      subject,
      immutableKey: classified.immutableKey ?? null,
    });
  });

  // Two publishes of one version are one too many. A registry answers the second
  // with a refusal and an account flag, so the plan refuses it first and names
  // both operations: the caller has a retry bug, not a merge opportunity.
  const immutable = new Map();
  for (const event of events) {
    if (event.immutableKey === null) continue;
    const previous = immutable.get(event.immutableKey);
    if (previous) {
      refuse('bad_event', `${event.id} and ${previous.id} are the same immutable write (${event.immutableKey}), and a registry will not take it twice`);
    }
    immutable.set(event.immutableKey, event);
  }

  const firstSeq = new Map();
  const seqOf = new Map();
  for (const event of events) {
    seqOf.set(event.id, event.seq);
    const slot = event.key ?? event.id;
    if (!firstSeq.has(slot)) firstSeq.set(slot, event.seq);
  }

  const reads = events
    .filter((event) => event.class === OP_CLASS.READ)
    .map((event) => call({ id: `read:${event.id}`, event, from: [event.id], at: null }));

  const coalescible = events.filter((event) => event.class === OP_CLASS.COALESCIBLE);
  const { merged, superseded } = coalescible.length > 0
    ? coalesce(coalescible)
    : { merged: [], superseded: [] };
  const coalesced = merged.map((event) => {
    // A write that names no key is its own group, named by its id. Comparing
    // `member.key` alone put every keyless write in one group called `null`,
    // so two unrelated calls shared an id and both claimed every source.
    const group = event.key ?? event.id;
    const members = coalescible.filter((member) => (member.key ?? member.id) === group);
    oneSubject(members, 'a coalesce');
    return call({ id: `call:${group}`, event, from: members.map((member) => member.id), at: null, key: group });
  });

  const squashed = [];
  const groups = new Map();
  for (const event of events) {
    if (event.class !== OP_CLASS.SQUASHABLE) continue;
    const key = event.key ?? event.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(event);
  }
  for (const [key, members] of groups) {
    oneSubject(members, 'a squash');
    const { merged: [one], absorbed } = squash(members, { id: `call:${key}` });
    // A merge costs the sum only when a member's provider says it is billed per
    // item. A forge bills a call, so a merged label write costs one however many
    // labels it carries; an agent API bills inputs, so forty chunks cost forty.
    // Coalescing needs no such rule: the survivors are single writes.
    const weighed = members.some((member) => member.weighed === true);
    const weight = weighed ? members.reduce((total, member) => total + (member.weight ?? 1), 0) : 1;
    squashed.push(call({ id: one.id, event: one, from: absorbed, at: null, key, weight }));
  }

  // A serial write with a declared identity is the same write when it repeats
  // with the same payload, so the repeat is dropped as a duplicate rather than
  // sent twice. A repeat with a different payload is not the same write, so it
  // stays: the provider refuses it and the operator sees the bug instead of a
  // silent merge.
  const duplicates = [];
  const named = new Map();
  const serialEvents = [];
  for (const event of events) {
    if (event.class !== OP_CLASS.SERIAL) continue;
    if (event.key !== null) {
      const previous = named.get(event.key);
      if (previous && samePayload(previous, event)) {
        duplicates.push(event.id);
        continue;
      }
      named.set(event.key, event);
    }
    serialEvents.push(event);
  }

  const paced = pace(serialEvents, { intervalMs });
  const serial = paced.map((event) => call({ id: event.id, event, from: [event.id], at: event.at }));

  const calls = [...coalesced, ...squashed, ...serial]
    .sort((a, b) => (firstSeq.get(a.key ?? a.from[0]) ?? 0) - (firstSeq.get(b.key ?? b.from[0]) ?? 0) || a.order - b.order)
    .map((entry, index) => Object.freeze({ ...entry, order: index }));

  // A superseded write is named so nothing disappears silently. A superseded
  // write on a rule that asked for `abort` is also a CANCELLATION: the caller
  // must stop the call that is already in flight, not just ignore its result.
  const byId = new Map(events.map((event) => [event.id, event]));
  const cancellations = superseded.filter((id) => byId.get(id)?.abort === true);
  return { calls, reads, superseded: [...superseded, ...duplicates], cancellations };
}

// A plan is a JSON wire: a payload is what the transport will send, and two
// writes are the same write only when their payloads serialize the same. A
// payload JSON cannot carry - a cycle, a BigInt - is refused here, naming the
// operation, rather than throwing out of `JSON.stringify` with no operation
// attached to the error.
const serialize = (payload, id) => payloadJson(payload, { id, where: 'the gate' });

// The parsed payload is plain JSON data, so freezing it cannot surprise a
// caller with a Date or a class instance. A payload that JSON cannot carry was
// refused before this point.
function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}


// A call that reaches a transport is a request line and a set of headers, so
// the method, the path and every header are checked at this door as well as at
// the plan. A hand-built plan is public input, and `sendPlan` used to pass its
// op straight through because `planWrites` had checked its own.
function assertTransportRequest(entry, id) {
  let op;
  try {
    op = entry.op;
  } catch (error) {
    refuse('bad_event', `${id}: the call op could not be read: ${errorText(error)}`);
  }
  if (!op || typeof op !== 'object' || Array.isArray(op)) {
    refuse('bad_event', `${id}: a call needs an op with a method and a path`);
  }
  let method;
  let path;
  try {
    ({ method, path } = op);
  } catch (error) {
    refuse('bad_event', `${id}: the call op could not be read: ${errorText(error)}`);
  }
  if (typeof method !== 'string' || method.length === 0 || UNSENDABLE.test(method)) {
    refuse('bad_event', `${id}: a call method is a non-empty string without control characters`);
  }
  if (typeof path !== 'string' || path.length === 0 || UNSENDABLE.test(path)) {
    refuse('bad_event', `${id}: a call path is a non-empty string without control characters`);
  }
  if (entry.headers === undefined || entry.headers === null) return;
  if (typeof entry.headers !== 'object' || Array.isArray(entry.headers)) {
    refuse('bad_event', `${id}: call headers are an object`);
  }
  let headers;
  try {
    headers = Object.entries(entry.headers);
  } catch (error) {
    refuse('bad_event', `${id}: call headers could not be read: ${errorText(error)}`);
  }
  for (const [name, value] of headers) {
    if (typeof name !== 'string' || name.length === 0 || UNSENDABLE.test(name) || /[ :]/.test(name)) {
      refuse('bad_event', `${id}: a header name is a token without spaces, colons or control characters`);
    }
    if (value !== null && typeof value !== 'string' && typeof value !== 'number') {
      refuse('bad_event', `${id}: a header value is a string or a number`);
    }
    if (typeof value === 'string' && UNSENDABLE.test(value)) {
      refuse('bad_event', `${id}: a header value carrying a control character cannot become a header`);
    }
  }
}

// A transport answers with a response, and a response has a status. A
// transport that returns null, a bare string or `{ status: '200' }` used to be
// recorded as a sent call with no usable answer, so the receipt named a request
// that never had a reply. The shape is checked at the transport door and at the
// cache flight door, because both hand the gate a value from extension code.
function assertResponseShape(response, id) {
  if (response === null || typeof response !== 'object' || Array.isArray(response)) {
    refuse('bad_event', `${id}: a transport response is an object`);
  }
  if (!Number.isInteger(response.status) || response.status < 100 || response.status > 599) {
    refuse('bad_event', `${id}: a transport response status is a whole number from 100 to 599, got ${show(response.status)}`);
  }
  if (response.headers !== undefined && response.headers !== null
    && (typeof response.headers !== 'object' || Array.isArray(response.headers))) {
    refuse('bad_event', `${id}: transport response headers are an object or null`);
  }
  return response;
}

function copyResponse(response, id) {
  if (response === null || response === undefined) return response;
  if (typeof response !== 'object') return response;
  let own;
  try {
    own = { ...response };
  } catch (error) {
    refuse('bad_event', `${id}: the response could not be read: ${errorText(error)}`);
  }
  if (own.headers !== undefined && own.headers !== null && typeof own.headers === 'object' && !Array.isArray(own.headers)) {
    try {
      own.headers = Object.freeze({ ...own.headers });
    } catch (error) {
      refuse('bad_event', `${id}: the response headers could not be read: ${errorText(error)}`);
    }
  }
  if (own.body !== undefined && own.body !== null && typeof own.body === 'object') {
    own.body = copyFrozen(own.body);
  }
  return Object.freeze(own);
}

function samePayload(a, b) {
  return a.payloadJson === b.payloadJson;
}

function call({ id, event, from, at, key = event.key, weight = event.weight ?? 1 }) {
  return {
    id,
    key: key ?? null,
    class: event.class,
    op: event.op,
    payload: deepFreeze(event.payload),
    weight,
    at,
    from,
    order: event.seq,
    subject: event.subject ?? null,
  };
}

// A budget is the object createSubjectBudgets returns, and the gate calls
// peek(), spend() and windowMs. The fields are copied once and every later call
// uses the copy, so a getter cannot answer the gate with one method and the
// first call with another. A field that cannot be read is bad_event, not a
// stack out of the refusal.
function readBudget(budgets) {
  if (budgets === null) return null;
  let peek;
  let spend;
  let record;
  let windowMs;
  try {
    ({ peek, spend, record, windowMs } = budgets);
  } catch (error) {
    refuse('bad_event', `a subject budget could not be read: ${errorText(error)}`);
  }
  if (typeof budgets !== 'object' || Array.isArray(budgets)
    || typeof peek !== 'function' || typeof spend !== 'function'
    || !Number.isInteger(windowMs) || windowMs <= 0) {
    refuse('bad_event', 'a subject budget is the object createSubjectBudgets returns');
  }
  if (record !== undefined && typeof record !== 'function') {
    refuse('bad_event', 'a subject budget record is a function when it is present');
  }
  return Object.freeze({
    peek: peek.bind(budgets),
    spend: spend.bind(budgets),
    record: record === undefined ? undefined : record.bind(budgets),
    windowMs,
  });
}

// An in-flight cap is the object createInFlight returns: acquire(), release()
// and a positive waitSeconds. The fields are copied once for the same reason a
// budget's are: a getter that answers the gate must not answer the call.
function readInFlight(inFlight) {
  if (inFlight === null) return null;
  let acquire;
  let release;
  let waitSeconds;
  try {
    ({ acquire, release, waitSeconds } = inFlight);
  } catch (error) {
    refuse('bad_event', `an in-flight cap could not be read: ${errorText(error)}`);
  }
  if (typeof inFlight !== 'object' || Array.isArray(inFlight)
    || typeof acquire !== 'function' || typeof release !== 'function'
    || typeof waitSeconds !== 'number' || !Number.isFinite(waitSeconds) || waitSeconds <= 0) {
    refuse('bad_event', 'an in-flight cap is the object createInFlight returns');
  }
  return Object.freeze({
    acquire: acquire.bind(inFlight),
    release: release.bind(inFlight),
    waitSeconds,
  });
}

// A response cache is the object createResponseCache returns: key(), get(),
// set() and run(). The fields are copied once so a getter cannot answer the
// shape check with one method and the first lookup with another.
function readCache(cache) {
  if (cache === null) return null;
  let key;
  let get;
  let set;
  let run;
  try {
    ({ key, get, set, run } = cache);
  } catch (error) {
    refuse('bad_event', `a response cache could not be read: ${errorText(error)}`);
  }
  if (typeof cache !== 'object' || Array.isArray(cache)
    || typeof key !== 'function' || typeof get !== 'function'
    || typeof set !== 'function' || typeof run !== 'function') {
    refuse('bad_event', 'a response cache is the object createResponseCache returns');
  }
  return Object.freeze({
    key: key.bind(cache),
    get: get.bind(cache),
    set: set.bind(cache),
    run: run.bind(cache),
  });
}

// A response cache is synchronous on get, set and key; only run returns a
// promise. An async method would be silently treated as an entry object or as
// a store that answered nothing, and its rejection would surface as an
// unhandled promise. The thenable is disowned first, then refused by name.
function assertSyncCacheValue(value, id, what) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
  let then;
  try {
    then = value.then;
  } catch (error) {
    refuse('bad_event', `${id}: a cache ${what} could not be read: ${errorText(error)}`);
  }
  if (typeof then === 'function') {
    Promise.resolve(value).catch(() => {});
    refuse('bad_event', `${id}: a cache ${what} is synchronous, and it returned a promise`);
  }
  return value;
}

// One call spends from one row. A merge whose members disagree about the row is
// a merge of two different budgets, which is not a merge at all. A member that
// names no subject spends from the default row, so it agrees with `token`.
function oneSubject(events, what) {
  const kinds = new Set(events.map((event) => event.subject?.kind ?? SUBJECT.TOKEN));
  if (kinds.size > 1) {
    refuse('bad_event', `${what} merges ${[...kinds].join(' and ')} writes, and one call cannot spend from two rows`);
  }
}

// The longest wait a throttle header may ask for. The pace pack caps a
// Retry-After at an hour for the same reason: no forge issues a larger one on
// purpose, and a header nobody capped is a queue parked for as long as a proxy
// cares to say.
const MAX_WAIT_SECONDS = 60 * 60;

// One plan can spend from more than one row: a provider that publishes to npm,
// PyPI and a container registry counts per token, per account and per address,
// and the plan carries the kind on each call. `subjects` supplies a value per
// kind; a single `subject` is allowed only when every call shares that kind,
// because one value answering for two rows is the engine guessing. The same
// reading is used by writes and reads, so one call cannot be counted two ways.
function subjectRow({ subject, subjects }) {
  // The single subject is read once, before the plan is walked. A getter that
  // answered `token` for the first call and `account` for the second used to
  // spend one plan from two rows, which is the guess this option exists to
  // refuse.
  let singleKind = null;
  let singleValue = null;
  if (subject !== null) {
    if (typeof subject !== 'object' || Array.isArray(subject)) {
      refuse('bad_event', 'a subject is an object with a kind and a value');
    }
    let kind;
    let value;
    try {
      ({ kind, value } = subject);
    } catch (error) {
      if (isRefusal(error)) throw error;
      refuse('bad_event', `a subject could not be read: ${errorText(error)}`);
    }
    if (!SUBJECTS.includes(kind)) {
      refuse('bad_event', `a subject kind must be one of ${SUBJECTS.join(', ')}, got ${show(kind)}`);
    }
    singleKind = kind;
    singleValue = value;
  }

  return (entry) => {
    let entrySubject;
    try {
      entrySubject = entry.subject;
    } catch (error) {
      if (isRefusal(error)) throw error;
      refuse('bad_event', `${entry.id}: the call subject could not be read: ${errorText(error)}`);
    }
    let kind = SUBJECT.TOKEN;
    if (entrySubject !== undefined && entrySubject !== null) {
      if (typeof entrySubject !== 'object' || Array.isArray(entrySubject)) {
        refuse('bad_event', `${entry.id}: a call subject is an object`);
      }
      let ownKind;
      try {
        ({ kind: ownKind } = entrySubject);
      } catch (error) {
        if (isRefusal(error)) throw error;
        refuse('bad_event', `${entry.id}: the call subject could not be read: ${errorText(error)}`);
      }
      if (ownKind !== undefined && ownKind !== null) kind = ownKind;
    }
    if (!SUBJECTS.includes(kind)) {
      refuse('bad_event', `${entry.id}: a subject kind must be one of ${SUBJECTS.join(', ')}, got ${show(kind)}`);
    }
    let value = null;
    if (typeof subjects === 'function') {
      try {
        value = subjects({ ...entry, kind });
      } catch (error) {
        if (isRefusal(error)) throw error;
        refuse('bad_event', `${entry.id}: the subjects function could not be read: ${errorText(error)}`);
      }
    } else if (subjects && typeof subjects === 'object') {
      try {
        value = subjects[kind] ?? null;
      } catch (error) {
        if (isRefusal(error)) throw error;
        refuse('bad_event', `${entry.id}: the subject value could not be read: ${errorText(error)}`);
      }
    } else if (singleKind !== null) {
      if (singleKind !== kind) {
        refuse('bad_event', `this plan spends per ${kind} and the subject is a ${singleKind}: pass subjects so each call spends from its own row`);
      }
      value = singleValue;
    }
    if (typeof value !== 'string' || value.length === 0) {
      const label = typeof kind === 'string' ? kind : show(kind);
      refuse('bad_event', `no value for the ${label} subject: pass subjects.${label}`);
    }
    return { kind, value };
  };
}

/**
 * Make the calls in order, and turn a throttle into a deferral carrying the
 * forge's own number. A deferral always outlives the wait it was given, so a
 * queue cannot expire an event before the forge said to retry it.
 *
 * @param {{calls: Array<object>}} plan
 * @param {(call: object) => Promise<{status?: number, headers?: object}>|{status?: number, headers?: object}} transport
 * @param {{at?: number, maxAgeMs?: number, backoff?: Function, budgets?: object, subject?: object, subjects?: object|Function, inFlight?: object, jitterRatio?: number}} [options]
 * @returns {Promise<{sent: Array<object>, deferred: Array<object>}>}
 */
export async function sendPlan(plan, transport, options = {}) {
  const { at = 0, maxAgeMs = 60_000, backoff = backoffFromHeaders, budgets = null, subject = null, subjects = null, inFlight = null, jitterRatio = 0 } = assertOptions(options, 'sendPlan');
  if (!Number.isInteger(at)) refuse('bad_event', 'sendPlan needs a whole-number start clock');
  if (!Number.isInteger(maxAgeMs) || maxAgeMs <= 0) refuse('bad_event', 'sendPlan needs a positive whole-number max age');
  if (typeof backoff !== 'function') refuse('bad_event', 'sendPlan needs a backoff function');
  if (!plan || !Array.isArray(plan.calls)) refuse('bad_event', 'sendPlan needs a plan with calls');
  if (typeof transport !== 'function') refuse('bad_event', 'sendPlan needs a transport');
  const budget = readBudget(budgets);
  const cap = readInFlight(inFlight);
  // A budget without a subject is a number with no owner. The classifier names
  // the kind; the caller supplies the credential, because only the caller holds
  // it and a gate that derived a token from a payload would be logging secrets.
  if ((budget || cap) && !subject && !subjects) {
    refuse('bad_event', 'a budget or an in-flight cap needs a subject: pass the credential or channel you are spending from');
  }

  const rowFor = subjectRow({ subject, subjects });

  const sent = [];
  const deferred = [];
  for (const candidate of plan.calls) {
    // A call is copied once. A getter that answered a valid id at the row and a
    // different one in the receipt used to make the record name a different
    // call, and a weight getter could spend one price and report another.
    let raw;
    try {
      raw = { ...candidate };
    } catch (error) {
      refuse('bad_event', `a call could not be read: ${errorText(error)}`);
    }
    if (!raw || typeof raw.id !== 'string' || raw.id.length === 0) {
      refuse('bad_event', 'every call needs an id');
    }
    // The receipt and the transport see one call. A shallow freeze left `op`
    // and `headers` mutable, so a transport could rewrite the call the record
    // was about after the spend had already been decided.
    if (raw.op !== undefined && raw.op !== null && typeof raw.op === 'object' && !Array.isArray(raw.op)) {
      try {
        raw.op = Object.freeze({ ...raw.op });
      } catch (error) {
        refuse('bad_event', `${raw.id}: the call op could not be read: ${errorText(error)}`);
      }
    }
    if (raw.headers !== undefined && raw.headers !== null && typeof raw.headers === 'object' && !Array.isArray(raw.headers)) {
      try {
        raw.headers = Object.freeze({ ...raw.headers });
      } catch (error) {
        refuse('bad_event', `${raw.id}: the call headers could not be read: ${errorText(error)}`);
      }
    }
    if (raw.payload !== undefined && raw.payload !== null && typeof raw.payload === 'object') {
      try {
        raw.payload = copyFrozen(raw.payload);
      } catch (error) {
        refuse('bad_event', `${raw.id}: the call payload could not be read: ${errorText(error)}`);
      }
    }
    const entry = Object.freeze(raw);
    assertTransportRequest(entry, entry.id);
    const row = budget || cap ? rowFor(entry) : null;
    // A cap that is full is a deferral, not a drop. The wait is jittered because
    // every caller that hit the same ceiling would otherwise retry at the same
    // instant, which is the herd the cap was meant to avoid.
    if (cap && !cap.acquire(row)) {
      const wait = jitter(cap.waitSeconds, { ratio: jitterRatio, seed: entry.id });
      deferred.push(deferEvent(
        { ...entry, retryAfterSeconds: wait, reason: 'in-flight' },
        { at, maxAgeMs: Math.max(maxAgeMs, wait * 1000) },
      ));
      continue;
    }
    try {
      // A full budget is a deferral, not a drop: the call still happens, in the
      // next window, and the wait is the window the limit is counted over.
      if (budget && !budget.spend(row, entry.weight ?? 1)) {
        const wait = jitter(Math.max(1, Math.ceil(budget.windowMs / 1000)), { ratio: jitterRatio, seed: entry.id });
        deferred.push(deferEvent(
          { ...entry, retryAfterSeconds: wait, reason: 'budget' },
          { at, maxAgeMs: Math.max(maxAgeMs, wait * 1000) },
        ));
        continue;
      }
      let rawResponse;
      try {
        rawResponse = await transport(entry);
      } catch (error) {
        if (isRefusal(error)) throw error;
        refuse('transport_failed', `${entry.id}: the transport threw: ${errorText(error)}`);
      }
      const response = assertResponseShape(copyResponse(rawResponse, entry.id), entry.id);
      let wait;
      try {
        wait = backoff(response ?? {}, Math.floor(at / 1000));
      } catch (error) {
        refuse('bad_event', `${entry.id}: a backoff function failed: ${errorText(error)}`);
      }
      if (wait !== null && (!Number.isFinite(wait) || wait <= 0)) {
        refuse('bad_event', `${entry.id}: a backoff is a positive number of seconds or null, got ${show(wait)}`);
      }
      if (wait === null) {
        sent.push(Object.freeze({ ...entry, response: response ?? null }));
        continue;
      }
      const clamped = wait > MAX_WAIT_SECONDS;
      // Jitter never lifts a wait above the cap the header already has.
      const seconds = Math.min(MAX_WAIT_SECONDS, jitter(clamped ? MAX_WAIT_SECONDS : wait, { ratio: jitterRatio, seed: entry.id }));
      deferred.push(deferEvent(
        { ...entry, retryAfterSeconds: seconds, ...(clamped ? { retryAfterAsked: wait } : {}) },
        { at, maxAgeMs: Math.max(maxAgeMs, seconds * 1000) },
      ));
    } finally {
      if (cap && row) cap.release(row);
    }
  }
  return { sent, deferred };
}

// A conditional read is the same read with one header added. The entry is not
// mutated, because a plan is data and a second caller may hold the same one.
function withConditional(entry, etag) {
  if (typeof etag !== 'string' || etag.length === 0) return entry;
  // The cache is the second door into If-None-Match, and a custom cache can
  // hand back anything. A value that would end the header is refused here, not
  // sent, even though the connector already checks the etag on an event.
  if (UNSENDABLE.test(etag)) {
    refuse('bad_event', `${entry.id}: cached etag cannot be sent as If-None-Match`);
  }
  return { ...entry, headers: Object.freeze({ ...(entry.headers ?? {}), 'if-none-match': etag }) };
}

/**
 * Make the reads in a plan, revalidating against a cache when one is passed.
 *
 * A read is the same read when the subject, the method and the path agree, so
 * two identical reads in flight are one call. When the cache holds an etag the
 * request carries `headers['if-none-match']`, a 304 reuses the cached body and
 * costs nothing, and a 2xx stores the body and its etag. A response without an
 * etag is not stored, because an entry that cannot be revalidated is a guess.
 *
 * @param {{reads: Array<object>}} plan
 * @param {(read: object) => Promise<{status?: number, headers?: object, body?: *}>|{status?: number, headers?: object, body?: *}} transport
 * @param {{cache?: object, at?: number, maxAgeMs?: number, backoff?: Function, budgets?: object, subject?: object, subjects?: object|Function, inFlight?: object, jitterRatio?: number}} [options]
 * @returns {Promise<{sent: Array<object>, deferred: Array<object>}>}
 */
export async function sendReads(plan, transport, options = {}) {
  const { cache = null, at = 0, maxAgeMs = 60_000, backoff = backoffFromHeaders, budgets = null, subject = null, subjects = null, inFlight = null, jitterRatio = 0 } = assertOptions(options, 'sendReads');
  if (!Number.isInteger(at)) refuse('bad_event', 'sendReads needs a whole-number start clock');
  if (!Number.isInteger(maxAgeMs) || maxAgeMs <= 0) refuse('bad_event', 'sendReads needs a positive whole-number max age');
  if (typeof backoff !== 'function') refuse('bad_event', 'sendReads needs a backoff function');
  if (!plan || !Array.isArray(plan.reads)) refuse('bad_event', 'sendReads needs a plan with reads');
  if (typeof transport !== 'function') refuse('bad_event', 'sendReads needs a transport');
  const budget = readBudget(budgets);
  const cap = readInFlight(inFlight);
  const store = readCache(cache);
  // A read is counted against the same subject a write is, and a cache keyed by
  // subject cannot key on nothing, so the value is required whenever either is
  // in play.
  if ((budget || cap || store) && !subject && !subjects) {
    refuse('bad_event', 'a budget, an in-flight cap or a cache needs a subject: pass the credential or channel the read belongs to');
  }

  const rowFor = subjectRow({ subject, subjects });
  const sent = [];
  const deferred = [];
  for (const candidate of plan.reads) {
    // The read and its op are copied once. A getter that answered a valid id,
    // method or path at validation and a different value at the transport used
    // to key one read and dial another.
    let entry;
    try {
      entry = { ...candidate };
    } catch (error) {
      refuse('bad_event', `a read could not be read: ${errorText(error)}`);
    }
    if (!entry || typeof entry.id !== 'string' || entry.id.length === 0) {
      refuse('bad_event', 'every read needs an id');
    }
    const op = entry.op;
    if (!op || typeof op !== 'object' || Array.isArray(op)) {
      refuse('bad_event', `${entry.id}: a read needs an op with a method and a path`);
    }
    let opCopy;
    try {
      opCopy = { ...op };
    } catch (error) {
      refuse('bad_event', `${entry.id}: the read op could not be read: ${errorText(error)}`);
    }
    const method = opCopy.method;
    const path = opCopy.path;
    if (typeof method !== 'string' || typeof path !== 'string') {
      refuse('bad_event', `${entry.id}: a read needs an op with a method and a path`);
    }
    let headers;
    if (entry.headers !== undefined && entry.headers !== null && typeof entry.headers === 'object' && !Array.isArray(entry.headers)) {
      try {
        headers = Object.freeze({ ...entry.headers });
      } catch (error) {
        refuse('bad_event', `${entry.id}: the read headers could not be read: ${errorText(error)}`);
      }
    } else {
      headers = entry.headers;
    }
    const request = Object.freeze({ ...entry, op: Object.freeze(opCopy), headers });
    assertTransportRequest(request, request.id);
    const row = budget || cap || store ? rowFor(request) : null;
    let cacheKey = null;
    if (store) {
      try {
        cacheKey = store.key({ subject: row, method, path });
      } catch (error) {
        refuse('bad_event', `${request.id}: a cache key could not be made: ${errorText(error)}`);
      }
      cacheKey = assertSyncCacheValue(cacheKey, request.id, 'key');
      if (typeof cacheKey !== 'string' || cacheKey.length === 0) {
        refuse('bad_event', `${request.id}: a cache key is a non-empty string`);
      }
    }
    // The etag is read once, and only a string makes the read conditional. A
    // non-string used to be truthy at the budget door and absent from the
    // header, so a full row let a plain read through.
    let cachedEtag = null;
    let cached = null;
    if (cacheKey) {
      let cachedEntry;
      try {
        cachedEntry = store.get(cacheKey);
      } catch (error) {
        refuse('bad_event', `${request.id}: the cache entry could not be read: ${errorText(error)}`);
      }
      cachedEntry = assertSyncCacheValue(cachedEntry, request.id, 'get');
      if (cachedEntry !== null && cachedEntry !== undefined) {
        if (typeof cachedEntry !== 'object' || Array.isArray(cachedEntry)) {
          refuse('bad_event', `${request.id}: a cache entry is an object`);
        }
        try {
          cached = Object.freeze({ ...cachedEntry });
        } catch (error) {
          refuse('bad_event', `${request.id}: the cache entry could not be read: ${errorText(error)}`);
        }
        cachedEtag = cached.etag ?? null;
      }
      if (cachedEtag !== null && typeof cachedEtag !== 'string') {
        refuse('bad_event', `${request.id}: a cached etag is a string or null`);
      }
    }
    const conditional = typeof cachedEtag === 'string' && cachedEtag.length > 0 ? cachedEtag : null;
    // A conditional read may be free, so a full row still lets it through. A
    // plain read will spend, so it is deferred until the window opens.
    if (budget && !conditional && budget.peek(row).exhausted) {
      const wait = jitter(Math.max(1, Math.ceil(budget.windowMs / 1000)), { ratio: jitterRatio, seed: request.id });
      deferred.push(deferEvent(
        { ...request, retryAfterSeconds: wait, reason: 'budget' },
        { at, maxAgeMs: Math.max(maxAgeMs, wait * 1000) },
      ));
      continue;
    }
    if (cap && !cap.acquire(row)) {
      const wait = jitter(cap.waitSeconds, { ratio: jitterRatio, seed: request.id });
      deferred.push(deferEvent(
        { ...request, retryAfterSeconds: wait, reason: 'in-flight' },
        { at, maxAgeMs: Math.max(maxAgeMs, wait * 1000) },
      ));
      continue;
    }
    try {
      // The entry was copied once at `store.get`, before the flight starts,
      // and that copy is both the validator and the body a 304 reuses.
      // `store.get` and `store.run` can disagree if the entry changes between
      // them, so the gate does not let one name the request and the other name
      // the receipt. `run` gets the loader; it does not get to choose the entry
      // the gate already read.
      const load = async () => {
        let rawResponse;
        try {
          rawResponse = await transport(withConditional(request, cached?.etag));
        } catch (error) {
          if (isRefusal(error)) throw error;
          refuse('transport_failed', `${request.id}: the transport threw: ${errorText(error)}`);
        }
        return { cached, response: assertResponseShape(copyResponse(rawResponse, request.id), request.id) };
      };
      let flight;
      if (cacheKey) {
        try {
          flight = await store.run(cacheKey, load);
        } catch (error) {
          if (isRefusal(error)) throw error;
          refuse('bad_event', `${request.id}: a cache flight failed: ${errorText(error)}`);
        }
      } else {
        flight = await load(null);
      }
      // A custom cache's `run` is extension-shaped: it can return null, a
      // primitive or an object whose response getter throws. Reading that
      // shape here was a stack in the parent after the flight had already
      // happened, so the flight and its response cross the same copy door as
      // every other cache and transport value.
      if (!flight || typeof flight !== 'object' || Array.isArray(flight)) {
        refuse('bad_event', `${request.id}: a cache flight is an object`);
      }
      let rawResponse;
      try {
        rawResponse = flight.response;
      } catch (error) {
        refuse('bad_event', `${request.id}: a flight response could not be read: ${errorText(error)}`);
      }
      const response = assertResponseShape(copyResponse(rawResponse, request.id), request.id);
      if (response === null || typeof response !== 'object' || Array.isArray(response)) {
        refuse('bad_event', `${request.id}: a cache flight carries a response object`);
      }
      if (response?.status === 304) {
        // A 304 validates the etag that the loader actually sent, not the etag
        // this caller happened to read before joining the flight. A cache that
        // changed between `get` and `run` used to pair one validator with
        // another entry's body.
        // The flight carries the entry its loader actually sent, which is
        // what a second caller that joined after an eviction does not have.
        // Requiring this caller's own `conditional` refused a legal 304 when
        // the first caller was the one holding the etag.
        // A custom cache's `run` can hand back any object, and reading its
        // fields later would be a stack after the 304 was already accepted.
        // The flight's entry is copied and read once, like every other cache
        // door here.
        let validated;
        try {
          validated = flight.cached ? { ...flight.cached } : null;
        } catch (error) {
          refuse('bad_event', `${request.id}: the flight cache entry could not be read: ${errorText(error)}`);
        }
        if (!validated || typeof validated.etag !== 'string' || validated.etag.length === 0) {
          refuse('bad_event', `${request.id}: the transport answered 304 to a request with no etag`);
        }
        let body;
        try {
          body = copyFrozen(validated.body ?? null);
        } catch (error) {
          refuse('bad_event', `${request.id}: the cached body could not be read: ${errorText(error)}`);
        }
        try {
          assertSyncCacheValue(
            store.set(cacheKey, { etag: response.headers?.etag ?? validated.etag, body, status: validated.status }),
            request.id,
            'set',
          );
        } catch (error) {
          if (isRefusal(error)) throw error;
          refuse('bad_event', `${request.id}: the cache could not be updated: ${errorText(error)}`);
        }
        sent.push(Object.freeze({ ...request, response: response ?? null, body, revalidated: true }));
        continue;
      }
      // A 304 is the only free answer. Anything else was a request the forge
      // answered, so it is recorded even if that takes a full row past its
      // limit: `spend` would refuse the fact, and a count that refuses a call
      // the forge already answered undercounts the next window.
      if (budget) {
        const price = request.weight ?? 1;
        if (budget.record) budget.record(row, price);
        else budget.spend(row, price);
      }
      if (cacheKey && response && Number.isInteger(response.status) && response.status >= 200 && response.status < 300) {
        try {
          assertSyncCacheValue(
            store.set(cacheKey, { etag: response.headers?.etag, body: response.body ?? null, status: response.status }),
            request.id,
            'set',
          );
        } catch (error) {
          if (isRefusal(error)) throw error;
          refuse('bad_event', `${request.id}: the cache could not be stored: ${errorText(error)}`);
        }
      }
      let wait;
      try {
        wait = backoff(response ?? {}, Math.floor(at / 1000));
      } catch (error) {
        refuse('bad_event', `${request.id}: a backoff function failed: ${errorText(error)}`);
      }
      if (wait !== null && (!Number.isFinite(wait) || wait <= 0)) {
        refuse('bad_event', `${request.id}: a backoff is a positive number of seconds or null, got ${show(wait)}`);
      }
      if (wait === null) {
        sent.push(Object.freeze({ ...request, response: response ?? null, body: response?.body ?? null }));
        continue;
      }
      const clamped = wait > MAX_WAIT_SECONDS;
      const seconds = Math.min(MAX_WAIT_SECONDS, jitter(clamped ? MAX_WAIT_SECONDS : wait, { ratio: jitterRatio, seed: request.id }));
      deferred.push(deferEvent(
        { ...request, retryAfterSeconds: seconds, ...(clamped ? { retryAfterAsked: wait } : {}) },
        { at, maxAgeMs: Math.max(maxAgeMs, seconds * 1000) },
      ));
    } finally {
      if (cap && row) cap.release(row);
    }
  }
  return { sent, deferred };
}
