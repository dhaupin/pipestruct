import { PERMISSION } from './fabric.mjs';
import { assertOptions, isRefusal, refuse, errorText, show } from './refusals.mjs';

// A stage is the frame around a lifecycle rather than around an event. CI,
// a publish and a request all have a before, a during and an after, and the
// same three questions apply: may this run, may it act, and what did it do.
export const LIFECYCLE = Object.freeze({
  CI: 'ci',
  PUBLISH: 'publish',
  REQUEST: 'request',
});

export const PHASE = Object.freeze({
  BEFORE: 'before',
  DURING: 'during',
  AFTER: 'after',
});

// What a phase may do, and the matrix is the rule rather than a table: a
// `before` decides and refuses, a `during` acts and dials, an `after` only
// observes. `after` never decides, because a post-phase that can decide is a
// post-phase that can rewrite history. `before` never dials, because a gate
// that has already acted has nothing left to refuse. A before step that needs
// to know whether a dial would be allowed asks the fabric with `may`, which is
// a question about a grant and not the exercise of one.
export const STAGES = Object.freeze({
  'ci/before': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]),
  'ci/during': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE, PERMISSION.DIAL]),
  'ci/after': Object.freeze([PERMISSION.OBSERVE]),
  'publish/before': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]),
  'publish/during': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE, PERMISSION.DIAL]),
  'publish/after': Object.freeze([PERMISSION.OBSERVE]),
  'request/before': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]),
  'request/during': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE, PERMISSION.DIAL]),
  'request/after': Object.freeze([PERMISSION.OBSERVE]),
});

export const STAGE_NAMES = Object.freeze(Object.keys(STAGES));

// What a phase is FOR, in one clause, so a refusal reads like a rule rather
// than like an index out of range.
const DUTY = Object.freeze({
  [PHASE.BEFORE]: 'decides and refuses, and does not act',
  [PHASE.DURING]: 'acts and dials',
  [PHASE.AFTER]: 'only observes',
});

const namePart = (value) => (typeof value === 'string' ? value : show(value));
export const stageName = (lifecycle, phase) => `${namePart(lifecycle)}/${namePart(phase)}`;

export function assertStage(lifecycle, phase) {
  const name = stageName(lifecycle, phase);
  if (!STAGE_NAMES.includes(name)) refuse('unknown_stage', name);
  return name;
}

export function createStage(options = {}) {
  const {
    lifecycle,
    phase,
    fabric = null,
    traveler = null,
    travelers = [],
    require: required = [],
  } = assertOptions(options, 'createStage');
  const name = assertStage(lifecycle, phase);
  if (!Array.isArray(travelers)) refuse('bad_usage', `stage ${name} takes a list of travelers`);
  if (!Array.isArray(required) || required.some((id) => typeof id !== 'string' || id.length === 0)) {
    refuse('bad_usage', `stage ${name} takes a list of required step names`);
  }
  // A cast member is a handle, and its fields are read once into a frozen
  // copy. Checking the shape and then reading `permissions` again for the
  // narrowing let a stateful getter pass as a list and answer a non-list to
  // the filter, which left a TypeError where the stage promised a refusal.
  const pinCastMember = (member) => {
    if (!member || typeof member !== 'object') {
      refuse('unknown_traveler', `stage ${name} needs traveler handles`);
    }
    let id;
    let layer;
    let groups;
    let permissions;
    let objects;
    let assertFn;
    let may;
    try {
      id = member.id;
      layer = member.layer;
      groups = member.groups;
      permissions = member.permissions;
      objects = member.objects;
      assertFn = member.assert;
      may = member.may;
    } catch (error) {
      refuse('unknown_traveler', `stage ${name} could not read a traveler: ${errorText(error)}`);
    }
    if (typeof id !== 'string' || typeof layer !== 'string'
      || !Array.isArray(groups) || !Array.isArray(permissions) || !Array.isArray(objects)
      || typeof assertFn !== 'function' || typeof may !== 'function') {
      refuse('unknown_traveler', `stage ${name} needs traveler handles`);
    }
    return Object.freeze({
      id,
      layer,
      groups: Object.freeze([...groups]),
      permissions: Object.freeze([...permissions]),
      objects: Object.freeze([...objects]),
      assert: assertFn,
      may,
    });
  };
  const allowed = STAGES[name];
  // An after stage is a witness, so it needs no authority to decide. A before
  // or a during stage is a gate, so it must hold the authority to stop.
  const gate = phase !== PHASE.AFTER;
  const cast = (traveler ? [traveler, ...travelers] : [...travelers]).map(pinCastMember);

  // No single layer holds both decide and dial, so a stage that both decides
  // and dials is run by a cast, one traveller per layer, exactly like a
  // tenant. Each keeps its own layer's cap, and the stage's authority is the
  // union of theirs.
  if (fabric) {
    if (cast.length === 0) refuse('unknown_traveler', `stage ${name} needs a traveler`);
    const held = new Set();
    for (const member of cast) {
      member.assert(PERMISSION.OBSERVE, `stage:${name}`);
      for (const permission of member.permissions) held.add(permission);
    }
    if (gate && !held.has(PERMISSION.DECIDE)) {
      refuse('not_granted', `${name} is a gate and its cast holds no decide`);
    }
  }

  // The matrix is the rule, so it has to bite where the acting happens. A step
  // is handed a NARROWED traveler: one that holds what the stage allows and
  // nothing else, so an `after` step cannot dial even when the traveler it was
  // built with holds dial, and a `before` step cannot act on what it is still
  // deciding. The narrowing is a refusal by name, not a silent trim, because a
  // trimmed traveler looks like a granted one.
  const narrow = (member) => Object.freeze({
    id: member.id,
    layer: member.layer,
    // The narrowed handle advertises what it holds, so the lists are copies
    // too. Keeping the member's arrays let a caller mutate the handle's
    // declared groups or objects after the stage was built.
    groups: Object.freeze([...member.groups]),
    permissions: Object.freeze(member.permissions.filter((permission) => allowed.includes(permission))),
    objects: Object.freeze([...member.objects]),
    may(permission, objectKey) {
      if (!allowed.includes(permission)) return false;
      return member.may(permission, objectKey);
    },
    assert(permission, objectKey) {
      if (!allowed.includes(permission)) {
        refuse('stage_refused', `${name} may not ${permission}: a ${phase} stage ${DUTY[phase]}`);
      }
      return member.assert(permission, objectKey);
    },
  });

  const narrowed = cast.map(narrow);
  const receipts = [];
  const ran = new Set();

  const stage = {
    name,
    lifecycle,
    phase,
    gate,
    // What a pipe or a caller should act through while this stage is running.
    traveler: narrowed[0] ?? null,
    travelers: Object.freeze(narrowed),

    // A step returns nothing, the same rule as a hook and for the same reason:
    // a return value is how a rewrite starts. The step either completed or it
    // refused, and either way the receipt says so.
    step(options = {}) {
      const { id, fn } = assertOptions(options, 'a stage step');
      if (typeof id !== 'string' || id.length === 0) refuse('unknown_stage', 'a step needs an id');
      if (typeof fn !== 'function') refuse('unknown_stage', `${id} is not a function`);
      if (ran.has(id)) refuse('duplicate_object', `step ${id}`);

      let result;
      try {
        result = fn({ stage, fabric, traveler: narrowed[0] ?? null, travelers: narrowed });
      } catch (error) {
        if (isRefusal(error)) {
          receipts.push(Object.freeze({ stage: name, step: id, ok: false, code: error.code, detail: error.detail }));
          // The stage refusal names the step and the reason it stopped, so a
          // caller reads one line rather than a stack of nested codes.
          refuse('stage_refused', `${name} stopped at ${id}: ${error.code}${error.detail ? ` (${error.detail})` : ''}`);
        }
        receipts.push(Object.freeze({ stage: name, step: id, ok: false, code: 'threw', detail: errorText(error) }));
        refuse('stage_refused', `${name} broke at ${id}: ${errorText(error)}`);
      }

      let then;
      try {
        then = result?.then;
      } catch (error) {
        refuse('stage_refused', `${name} could not read ${id}'s return value: ${errorText(error)}`);
      }
      if (typeof then === 'function') {
        Promise.resolve(result).catch(() => {});
        refuse('stage_rewrite', `${id} at ${name} returned a promise, and a stage step is synchronous`);
      }
      if (result !== undefined) refuse('stage_rewrite', `${id} at ${name} returned a value`);

      ran.add(id);
      receipts.push(Object.freeze({ stage: name, step: id, ok: true }));
      return stage;
    },

    done() {
      const missing = required.filter((id) => !ran.has(id));
      if (missing.length > 0) refuse('stage_incomplete', `${name} is missing ${missing.join(', ')}`);
      return Object.freeze({
        ok: true,
        stage: name,
        lifecycle,
        phase,
        gate,
        may: allowed,
        steps: Object.freeze([...ran]),
        receipts: Object.freeze([...receipts]),
      });
    },

    receipts: () => Object.freeze([...receipts]),
  };

  return Object.freeze(stage);
}
