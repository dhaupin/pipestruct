import { ACTION, OP_CLASS, VERDICT, assertDecision, decision, deepFreeze, receipt } from './contract.mjs';
import { coalesce, createBudget, deferEvent, squash } from './levers.mjs';
import { assertOptions, isRefusal, refuse, show, errorText } from './refusals.mjs';
import { assertTraceMode, createTrace } from './trace.mjs';
import { HOOK, packHooks, runHook, runPackHooks } from './hooks.mjs';
import { PERMISSION } from './fabric.mjs';
import { LIFECYCLE, PHASE } from './stages.mjs';
import { assertTier } from './tiers.mjs';
import { assertStageAllowed } from './agent.mjs';

// One pipe over a list of events. The harness owns the order of operations:
// plan the trace entry, apply the pack's decision, then settle. The trace is
// therefore never behind the effect.
// Who is spending, on what, out of which line. The consumer is the traveler when
// a fabric is in play and the pipe itself when the pipe is the caller, which is
// the CLI case. A receipt that names neither is a receipt nobody can audit, so
// the block is always present and `audit` refuses a forward that lacks one.
function attributeFor({ traveler, pack, budget }) {
  return {
    consumer: traveler?.id ?? pack.id,
    capability: `pipe:${pack.id}`,
    budget: budget.limit,
    remaining: budget.remaining,
  };
}

// A pack may read the budget and spend from it, and may not replace it. The
// context is extension code: `budget.spend = () => true` used to turn a budget
// of one into as many forwards as the pack liked, because the harness called the
// method the pack had just written. The view closes over the real counter, and
// its traps refuse a write by name instead of letting a silent mutation pass.
function packBudget(budget) {
  const view = Object.freeze({
    get limit() {
      return budget.limit;
    },
    get spent() {
      return budget.spent;
    },
    get remaining() {
      return budget.remaining;
    },
    get exhausted() {
      return budget.exhausted;
    },
    spend(n = 1) {
      return budget.spend(n);
    },
  });
  const refuseWrite = () => refuse('bad_spend', 'a pack may spend a budget but not replace it');
  return new Proxy(view, {
    set: refuseWrite,
    defineProperty: refuseWrite,
    deleteProperty: refuseWrite,
    setPrototypeOf: refuseWrite,
  });
}

export function runPipe(options = {}) {
  let {
    pack,
    events,
    rendering,
    budget = createBudget(100),
    tier = 'private',
    at = 0,
    trace = null,
    hooks = null,
    fabric = null,
    traveler = null,
    decider = null,
    mode = 'live',
    pace = null,
    guard = null,
    stage = null,
    agent = null,
  } = assertOptions(options, 'runPipe');
  // A run's inputs are a declaration, and a declaration read before it is
  // checked is a stack waiting for a missing argument. `pack.decide` is not
  // required when a `decider` is supplied, because that is the one step a
  // caller may replace.
  if (!pack || typeof pack !== 'object') refuse('bad_usage', 'runPipe needs a pack');
  // A pack is extension code, so its identity and its one pluggable method are
  // read once into a frozen handle. A stateful id getter could otherwise pass
  // this gate under one name and write a receipt under another, and a decide
  // getter could pass the check and hand the run a different function.
  let packId;
  let packDecide;
  let packMembers;
  try {
    packId = pack.id;
    packDecide = pack.decide;
    packMembers = Object.hasOwn(pack, 'members') ? pack.members : null;
  } catch (error) {
    refuse('bad_usage', `a pack could not be read: ${errorText(error)}`);
  }
  if (typeof packId !== 'string' || packId.length === 0) {
    refuse('bad_usage', 'runPipe needs a pack with an id');
  }
  if (!decider && typeof packDecide !== 'function') {
    refuse('bad_usage', 'runPipe needs a pack with decide(), or a decider');
  }
  if (packMembers !== null && packMembers !== undefined && !Array.isArray(packMembers)) {
    refuse('bad_usage', 'a pack members field is a list');
  }
  const packHooksTable = packHooks(pack, packId);
  pack = Object.freeze({
    id: packId,
    decide: packDecide,
    hooks: packHooksTable,
    ...(packMembers === null || packMembers === undefined
      ? {}
      : { members: Object.freeze([...packMembers]) }),
  });
  if (!Array.isArray(events)) refuse('bad_event', 'runPipe needs a list of events');
  if (!budget || typeof budget.spend !== 'function' || !Number.isInteger(budget.limit)) {
    refuse('bad_usage', 'runPipe needs a budget with a limit and spend()');
  }
  assertTier(tier);
  assertTraceMode(mode);
  if (!Number.isInteger(at)) refuse('bad_usage', 'runPipe needs a whole-number start clock');
  if (!rendering || typeof rendering !== 'object') {
    refuse('bad_usage', 'runPipe needs a rendering with send() and dials');
  }
  // A rendering is read once, into a copy the whole run uses. A stateful
  // `send` getter could otherwise pass this check and then hand the effect a
  // value that is not a function, while a stateful `dials` could pass the
  // stage gate and then dial in a before phase.
  let renderingNameValue;
  let renderingDials;
  let renderingSend;
  try {
    renderingNameValue = rendering.name;
    renderingDials = rendering.dials;
    renderingSend = rendering.send;
  } catch (error) {
    refuse('bad_usage', `a rendering could not be read: ${errorText(error)}`);
  }
  if (typeof renderingSend !== 'function' || typeof renderingDials !== 'boolean') {
    refuse('bad_usage', 'runPipe needs a rendering with send() and dials');
  }
  rendering = Object.freeze({ name: renderingNameValue, dials: renderingDials, send: renderingSend });
  if (decider !== null && typeof decider !== 'function') refuse('bad_usage', 'a decider is a function');
  if (hooks !== null && (typeof hooks !== 'object' || typeof hooks.run !== 'function')) {
    refuse('bad_usage', 'runPipe needs hooks with run()');
  }
  if (trace !== null && (typeof trace !== 'object' || Array.isArray(trace))) {
    refuse('bad_usage', 'a trace is an object with plan(), settle() and toJSON()');
  }
  if (pace !== null && (typeof pace !== 'object' || typeof pace.take !== 'function')) {
    refuse('bad_usage', 'a pace needs take()');
  }
  if (guard !== null && typeof guard !== 'function') refuse('bad_usage', 'a guard is a function');
  if (fabric !== null && (typeof fabric !== 'object' || Array.isArray(fabric))) {
    refuse('bad_usage', 'a fabric is an object');
  }
  if (agent !== null && (typeof agent !== 'object' || Array.isArray(agent))) {
    refuse('bad_manifest', 'an agent is a definition object');
  }
  // A trace is evidence, so its three methods are pinned once. A stateful getter
  // could pass the shape check and then answer a non-function at plan or settle,
  // which is a TypeError after the first effect.
  if (trace !== null) {
    let tracePlan;
    let traceSettle;
    let traceToJSON;
    try {
      tracePlan = trace.plan;
      traceSettle = trace.settle;
      traceToJSON = trace.toJSON;
    } catch (error) {
      refuse('bad_usage', `a trace could not be read: ${errorText(error)}`);
    }
    if (typeof tracePlan !== 'function' || typeof traceSettle !== 'function' || typeof traceToJSON !== 'function') {
      refuse('bad_usage', 'a trace is an object with plan(), settle() and toJSON()');
    }
    trace = Object.freeze({ plan: tracePlan, settle: traceSettle, toJSON: traceToJSON });
  }
  // A pipe is a request, so it runs inside a request stage or it does not run.
  // `request/after` is refused by name: an after stage only observes, and a
  // pipe that decided would be a post-phase rewriting history.
  if (stage) {
    let stageName;
    let stageLifecycle;
    let stagePhase;
    let stageStep;
    let stageTraveler;
    try {
      stageName = stage.name;
      stageLifecycle = stage.lifecycle;
      stagePhase = stage.phase;
      stageStep = stage.step;
      stageTraveler = stage.traveler;
    } catch (error) {
      refuse('unknown_stage', `runPipe could not read a stage: ${errorText(error)}`);
    }
    if (typeof stageStep !== 'function' || typeof stageName !== 'string') {
      refuse('unknown_stage', 'runPipe needs a stage from createStage');
    }
    if (stageLifecycle !== LIFECYCLE.REQUEST) {
      refuse('unknown_stage', `a pipe is a request, and ${stageName} is a ${stageLifecycle} stage`);
    }
    if (stagePhase === PHASE.AFTER) {
      refuse('stage_refused', `${stageName} only observes; a pipe decides, so run it in request/before or request/during`);
    }
    // The matrix is the rule at the effect too: a before stage decides and
    // refuses, and the dial belongs to during. A pipe handed a dialing
    // rendering in before was acting in the phase that has nothing left to
    // refuse, so the rendering is refused before the first event is planned.
    if (stagePhase === PHASE.BEFORE && rendering.dials) {
      refuse('stage_refused', `${stageName} decides and does not act; a dialing rendering belongs in request/during`);
    }
    // The stage's narrowed traveler is the one that acts, so the pipe inherits
    // the stage's authority rather than the caller's. A caller that also names
    // a traveler does not get to replace the narrowing the stage performed.
    traveler = stageTraveler;
  }
  if (traveler !== null) {
    if (typeof traveler !== 'object') refuse('unknown_traveler', 'a traveler handle names its id');
    // The handle is read once. Its id names every receipt this run writes, so
    // a stateful getter that passed the gate as one tenant and named the
    // receipt as another would be a receipt that lies about who acted.
    let travelerId;
    let travelerAssert;
    try {
      travelerId = traveler.id;
      travelerAssert = traveler.assert;
    } catch (error) {
      refuse('unknown_traveler', `a traveler could not be read: ${errorText(error)}`);
    }
    if (typeof travelerId !== 'string' || travelerId.length === 0) {
      refuse('unknown_traveler', 'a traveler handle names its id');
    }
    if (fabric && typeof travelerAssert !== 'function') {
      refuse('unknown_traveler', 'a traveler under a fabric has assert()');
    }
    traveler = Object.freeze({ id: travelerId, assert: travelerAssert });
  }
  // An agent definition that lists its stages is a promise about where the agent
  // acts, and the runtime holds it to that promise.
  if (agent && stage) assertStageAllowed(agent, stage.name);

  // Under a fabric, nothing runs without a traveler, and the traveler must be
  // allowed to decide on this pipe. Outside a fabric the frame runs unmanaged,
  // which is what tests and a local run want and what a deployment must not do.
  if (fabric) {
    if (!traveler) refuse('unknown_traveler', `pipe ${pack.id} needs a traveler`);
    // A mash is granted by its members, not by an id of its own: composition
    // adds no authority, it can only narrow what the members already allow. So
    // each member is asserted and a mash cannot smuggle a pack the registry
    // never approved inside one it did.
    const members = Object.hasOwn(pack, 'members') ? pack.members : null;
    if (members !== null && members !== undefined) {
      if (!Array.isArray(members)) refuse('bad_usage', 'a pack members field is a list');
      for (const member of members) traveler.assert(PERMISSION.DECIDE, `pipe:${member.id}`);
    } else {
      traveler.assert(PERMISSION.DECIDE, `pipe:${pack.id}`);
    }
  }
  // decide() is the one pluggable step. In-process it is the pack's own
  // method; out of process it is a pull from a sandboxed worker that never
  // sees the state, the budget or the trace. Settling stays in the core.
  const decide = decider ?? ((context) => pack.decide(context));
  const spentBudget = packBudget(budget);
  const t = trace ?? createTrace({ pipe: pack.id, tier, mode, budget: budget.limit });
  const receipts = [];
  const pending = new Map();
  const queue = [];
  const state = new Map();
  let clock = at;

  try {
  for (const raw of events) {
    // A guard is how a document takes authority back mid-run. It runs before
    // the decision, so a revoked traveler cannot decide one more event.
    if (guard) guard();
    const event = normalizeEvent(raw);
    runPackHooks(pack, HOOK.BEFORE_DECIDE, { pipe: pack.id, event, tier });
    runHook(hooks, HOOK.BEFORE_DECIDE, { pipe: pack.id, event, tier });
    // A decider may hand back a raw object instead of going through decision(),
    // so the whole shape is checked here too. This is the one boundary every
    // decider crosses: in process, in a mash, or in a sandbox. The checked
    // copy is what settles, so a prototype cannot answer for a field.
    const decided = assertDecision(decide({ event, state, budget: spentBudget, at: clock }));
    // A merge is a promise about the event, not only about the decision. The
    // flush would refuse a serial event two phases later, after earlier events
    // had already settled; the decision is refused where it is made instead.
    if (decided.action === ACTION.MERGE) {
      const mode = decided.extra?.mergeMode ?? 'coalesce';
      const wanted = mode === 'squash' ? OP_CLASS.SQUASHABLE : OP_CLASS.COALESCIBLE;
      if (event.class !== wanted) {
        refuse('bad_decision', `${event.id} is ${event.class}, and a ${mode} merge needs a ${wanted} event`);
      }
    }
    runPackHooks(pack, HOOK.AFTER_DECIDE, { pipe: pack.id, event, decided, tier });
    runHook(hooks, HOOK.AFTER_DECIDE, { pipe: pack.id, event, decided, tier });

    t.plan({
      event: event.id,
      key: event.key,
      class: event.class,
      seq: event.seq,
      action: decided.action,
      verdict: decided.verdict,
      reason: decided.reason,
      attribution: attributeFor({ traveler, pack, budget }),
    });

    switch (decided.action) {
      case ACTION.MERGE: {
        const key = event.key ?? event.id;
        const mode = decided.extra?.mergeMode ?? 'coalesce';
        const slot = pending.get(key) ?? { mode, events: [] };
        // A merge group has one effect. Two decisions for the same key that ask
        // for different effects cannot both be honoured, and keeping the first
        // mode let a pack ask for squash and receive coalesce without a word.
        if (slot.mode !== mode) {
          refuse('bad_decision', `${event.id} asks for a ${mode} merge of ${key}, and an earlier event asked for ${slot.mode}`);
        }
        slot.events.push(event);
        pending.set(key, slot);
        receipts.push(receipt({ pipe: pack.id, event, decided, at: clock, attribution: attributeFor({ traveler, pack, budget }) }));
        break;
      }
      case ACTION.DEFER: {
        queue.push(deferEvent(event, { at: clock, maxAgeMs: decided.extra?.maxAgeMs }));
        receipts.push(receipt({ pipe: pack.id, event, decided, at: clock, attribution: attributeFor({ traveler, pack, budget }) }));
        break;
      }
      case ACTION.FORWARD:
      case ACTION.DEGRADE: {
        const outcome = settleForward({ pack, event, decided, rendering, budget, t, receipts, pipe: pack.id, at: clock, hooks, tier, pace, traveler });
        if (outcome.deferred) {
          queue.push(deferEvent(event, { at: clock, maxAgeMs: outcome.maxAgeMs }));
        }
        break;
      }
      case ACTION.DROP: {
        t.settle(event.id, { dropped: true, reason: decided.reason });
        receipts.push(receipt({ pipe: pack.id, event, decided, at: clock, attribution: attributeFor({ traveler, pack, budget }) }));
        break;
      }
      default:
        refuse('unknown_action', show(decided.action));
    }

    clock += 1;
  }

  // Flush the merges. Coalescing keeps the last write per key; squashing
  // folds the whole group into one operation with an identical effect.
  for (const [key, slot] of pending) {
    if (guard) guard();
    const merged =
      slot.mode === 'squash'
        ? squash(slot.events).merged[0]
        : coalesce(slot.events).merged[0];
    const decided = decision({
      verdict: VERDICT.SHAPED,
      action: ACTION.FORWARD,
      reason: slot.mode === 'squash'
        ? `squashed ${slot.events.length} writes of ${key}`
        : `coalesced ${slot.events.length} writes of ${key}`,
      key,
    });
    const outcome = settleForward({ pack, event: merged, decided, rendering, budget, t, receipts, pipe: pack.id, at: clock, hooks, tier, pace, traveler });
    if (outcome.deferred) {
      queue.push(deferEvent(merged, { at: clock, maxAgeMs: outcome.maxAgeMs }));
    }
    clock += 1;
  }

  // The run result is evidence. A caller that keeps the list and pushes a
  // receipt after the fact would change what the run says it did, so the
  // receipt and queue lists are frozen copies. The state map stays live because
  // a caller uses it to continue a run, not to rewrite its record.
  return Object.freeze({
    receipts: Object.freeze([...receipts]),
    trace: t.toJSON(),
    state,
    queue: Object.freeze([...queue]),
  });
  } catch (error) {
    // A hook may record a refusal, and may not replace one. A failure inside
    // the hook is swallowed here so the original refusal is what a caller sees.
    // A pack's own onRefusal is scoped to its run and gets the same point: the
    // four points are the pack's too, and a pack that watched only its own
    // decisions would never see the refusal that stopped them.
    const seen = { pipe: pack.id, error: deepFreeze(error), tier };
    for (const observe of [
      () => runPackHooks(pack, HOOK.ON_REFUSAL, seen),
      () => runHook(hooks, HOOK.ON_REFUSAL, seen),
    ]) {
      try {
        // The refusal is the frame's answer, so an observer reads it and does
        // not edit it: a hook that renamed the code would be renaming the
        // reason the caller sees.
        observe();
      } catch {
        // deliberately empty: the original refusal outranks the observer
      }
    }
    throw error;
  }
}

const renderingName = (rendering) => (typeof rendering.name === 'string'
  ? rendering.name
  : rendering.name == null ? 'the rendering' : show(rendering.name));

function budgetExhausted(budget) {
  let exhausted;
  try {
    exhausted = budget.exhausted;
  } catch (error) {
    refuse('bad_event', `a budget exhausted flag could not be read: ${errorText(error)}`);
  }
  if (typeof exhausted !== 'boolean') refuse('bad_event', 'a budget exhausted flag is true or false');
  return exhausted;
}

function settleForward({ pack, event, decided, rendering, budget, t, receipts, pipe, at, hooks = null, tier = null, pace = null, traveler = null }) {
  // A call that never happens must not spend a pace token any more than it
  // must spend a budget. The budget is checked before the bucket, so a full
  // quota defers without taking the outside world's token.
  const defer = (bounded) => {
    t.settle(event.id, { deferred: true, reason: bounded.reason });
    receipts.push(receipt({ pipe, event, decided: bounded, at, attribution: attributeFor({ traveler, pack, budget }) }));
    return { deferred: true, maxAgeMs: bounded.extra.maxAgeMs };
  };
  const budgetBounded = () => decision({
    verdict: VERDICT.BOUNDED,
    action: ACTION.DEFER,
    reason: 'budget exhausted, deferred',
    key: event.key ?? null,
    extra: { maxAgeMs: 60_000 },
  });

  if (rendering.dials && pace && budgetExhausted(budget)) {
    return defer(budgetBounded());
  }
  // Pacing is the outside world's limit and the budget is the frame's own.
  // The frame never sleeps and never retries. It defers, by name.
  if (rendering.dials && pace && !pace.take(1)) {
    const paced = decision({
      verdict: VERDICT.BOUNDED,
      action: ACTION.DEFER,
      reason: 'paced, no token',
      key: event.key ?? null,
      extra: { maxAgeMs: 30_000 },
    });
    return defer(paced);
  }

  let spent = false;
  try {
    spent = budget.spend(1);
  } catch (error) {
    // The token was taken for a call that will not happen.
    if (rendering.dials && pace && typeof pace.release === 'function') {
      try { pace.release(1); } catch { /* the original budget failure outranks the refund */ }
    }
    throw error;
  }
  if (!spent) {
    // A budget that filled between the preflight and the spend is the same
    // answer, and the pace token is returned when the pace can return one.
    if (rendering.dials && pace && typeof pace.release === 'function') {
      try { pace.release(1); } catch { /* the deferral is still the answer */ }
    }
    return defer(budgetBounded());
  }

  // The outcome is the effect's own record, and it is what the trace settles
  // and the receipt names. Frozen before a hook sees it, for the same reason
  // the event is: an observer that can rewrite it can report a call that did
  // not happen, or a status the wire never returned.
  let sent;
  try {
    sent = rendering.send(event);
  } catch (error) {
    if (isRefusal(error)) throw error;
    refuse('transport_failed', `${renderingName(rendering)} could not send ${event.id}: ${errorText(error)}`);
  }
  if (!sent || typeof sent !== 'object' || Array.isArray(sent)) {
    refuse('bad_event', `${renderingName(rendering)} returned no outcome for ${event.id}`);
  }
  // A rendering is synchronous for the same reason a hook is: the frame has no
  // place to await one, and a promise would settle after the run that called it.
  let then;
  try {
    then = sent.then;
  } catch (error) {
    refuse('bad_event', `${renderingName(rendering)} returned an outcome that could not be read: ${errorText(error)}`);
  }
  if (typeof then === 'function') {
    Promise.resolve(sent).catch(() => {});
    refuse('bad_event', `${renderingName(rendering)} returned a promise, and a rendering is synchronous`);
  }
  const outcome = deepFreeze(sent);
  runPackHooks(pack, HOOK.AFTER_FORWARD, { pipe, event, decided, outcome, tier });
  runHook(hooks, HOOK.AFTER_FORWARD, { pipe, event, decided, outcome, tier });
  t.settle(event.id, outcome);
  receipts.push(
    receipt({
      attribution: attributeFor({ traveler, pack, budget }),
      pipe,
      event,
      decided,
      outcome: outcome.rendering,
      at,
    }),
  );
  return { deferred: false };
}

export function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) refuse('bad_event', show(raw));
  // The event a caller wrote is the event the frame reads, not whatever its
  // prototype happens to answer. A copy of the own fields is the same rule the
  // options doors apply, and it keeps an inherited class or payload out of a
  // frozen record.
  let own;
  try {
    own = { ...raw };
  } catch (error) {
    refuse('bad_event', `an event could not be read: ${errorText(error)}`);
  }
  if (typeof own.id !== 'string' || own.id.length === 0) refuse('bad_event', 'event.id');
  if (typeof own.class !== 'string') refuse('bad_event', `${own.id} has no class`);
  if (!Object.values(OP_CLASS).includes(own.class)) {
    refuse('bad_event', `${own.id} has unknown class ${own.class}`);
  }
  // A key is a merge group, so it is a non-empty string or nothing, and the
  // check is here because `??` does not mean "or": an empty string is not
  // nullish, so every write that named `key: ""` landed in one merge group and
  // two unrelated writes folded into one forward. A number, an object or a
  // boolean is the same mistake with a worse symptom, since it reaches the
  // receipt and the srv frame as whatever it is. The same rule `assertDecision`
  // applies to a decision key, at the door the event comes in by.
  const key = own.key ?? null;
  if (key !== null && (typeof key !== 'string' || key.length === 0)) {
    const shown = typeof key === 'string' ? JSON.stringify(key) : `a ${typeof key}`;
    refuse('bad_event', `${own.id} has key ${shown}, and a key is a non-empty string or nothing`);
  }

  // Frozen before any extension code sees it: a hook that rewrites the event
  // after the decision would be rewriting the receipt's key and the effect's
  // destination, and it would be doing it without returning anything.
  // An absent sequence is zero, because a one-event caller should not have to
  // invent one. A sequence that is present and is not a whole number is a
  // refusal: defaulting `seq: '1'` or `1.5` to zero let two bad events share
  // one order position and made the ordering audit read them as ordered.
  let seq = 0;
  if (own.seq !== undefined && own.seq !== null) {
    if (!Number.isInteger(own.seq)) refuse('bad_event', `${own.id} has seq ${show(own.seq)}, and a sequence is a whole number`);
    seq = own.seq;
  }
  return deepFreeze({
    id: own.id,
    key,
    class: own.class,
    op: own.op ?? null,
    seq,
    payload: own.payload ?? null,
  });
}
