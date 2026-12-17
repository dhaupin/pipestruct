import { PERMISSION } from './fabric.mjs';
import { isRefusal, refuse } from './refusals.mjs';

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

// What a phase may do. `after` never decides: a post-phase that can decide is
// a post-phase that can rewrite history, and the whole point of an after is
// that the thing already happened. `before` decides, because a gate that
// cannot refuse is a formality.
export const STAGES = Object.freeze({
  'ci/before': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]),
  'ci/during': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE, PERMISSION.DIAL]),
  'ci/after': Object.freeze([PERMISSION.OBSERVE]),
  'publish/before': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]),
  'publish/during': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE, PERMISSION.DIAL]),
  'publish/after': Object.freeze([PERMISSION.OBSERVE]),
  'request/before': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE, PERMISSION.DIAL]),
  'request/during': Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE, PERMISSION.DIAL]),
  'request/after': Object.freeze([PERMISSION.OBSERVE]),
});

export const STAGE_NAMES = Object.freeze(Object.keys(STAGES));

export const stageName = (lifecycle, phase) => `${lifecycle}/${phase}`;

export function assertStage(lifecycle, phase) {
  const name = stageName(lifecycle, phase);
  if (!STAGE_NAMES.includes(name)) refuse('unknown_stage', name);
  return name;
}

export function createStage({ lifecycle, phase, fabric = null, traveler = null, travelers = [], require: required = [] }) {
  const name = assertStage(lifecycle, phase);
  const allowed = STAGES[name];
  // An after stage is a witness, so it needs no authority to decide. A before
  // or a during stage is a gate, so it must hold the authority to stop.
  const gate = phase !== PHASE.AFTER;
  const cast = traveler ? [traveler, ...travelers] : [...travelers];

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

  const receipts = [];
  const ran = new Set();

  const stage = {
    name,
    lifecycle,
    phase,
    gate,

    // A step returns nothing, the same rule as a hook and for the same reason:
    // a return value is how a rewrite starts. The step either completed or it
    // refused, and either way the receipt says so.
    step({ id, fn }) {
      if (typeof id !== 'string' || id.length === 0) refuse('unknown_stage', 'a step needs an id');
      if (typeof fn !== 'function') refuse('unknown_stage', `${id} is not a function`);
      if (ran.has(id)) refuse('duplicate_object', `step ${id}`);

      let result;
      try {
        result = fn({ stage, fabric, traveler, travelers: cast });
      } catch (error) {
        if (isRefusal(error)) {
          receipts.push({ stage: name, step: id, ok: false, code: error.code, detail: error.detail });
          // The stage refusal names the step and the reason it stopped, so a
          // caller reads one line rather than a stack of nested codes.
          refuse('stage_refused', `${name} stopped at ${id}: ${error.code}${error.detail ? ` (${error.detail})` : ''}`);
        }
        receipts.push({ stage: name, step: id, ok: false, code: 'threw', detail: error?.message ?? String(error) });
        refuse('stage_refused', `${name} broke at ${id}: ${error?.message ?? error}`);
      }

      if (result !== undefined) refuse('stage_rewrite', `${id} at ${name} returned a value`);

      ran.add(id);
      receipts.push({ stage: name, step: id, ok: true });
      return stage;
    },

    done() {
      const missing = required.filter((id) => !ran.has(id));
      if (missing.length > 0) refuse('stage_incomplete', `${name} is missing ${missing.join(', ')}`);
      return {
        ok: true,
        stage: name,
        lifecycle,
        phase,
        gate,
        may: allowed,
        steps: [...ran],
        receipts,
      };
    },

    receipts: () => [...receipts],
  };

  return stage;
}
