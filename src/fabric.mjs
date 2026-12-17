import { LAYERS } from './layers.mjs';
import { refuse } from './refusals.mjs';

// The global registry. Nothing runs under it without a traveler, and a
// traveler holds nothing it was not granted. The three adoption levels
// (a gate, a firewall, a mesh) are the same mechanism at different sizes,
// which is why there is one registry rather than a small one and a big one.
export const OBJECT_KIND = Object.freeze({
  PIPE: 'pipe',
  REPO: 'repo',
  SECRET: 'secret',
  SERVICE: 'service',
  STAGE: 'stage',
});

export const OBJECT_KINDS = Object.freeze(Object.values(OBJECT_KIND));

export const PERMISSION = Object.freeze({
  OBSERVE: 'observe',
  DECIDE: 'decide',
  DIAL: 'dial',
  HOLD: 'hold',
  SCHEDULE: 'schedule',
  ADMIN: 'admin',
});

export const PERMISSIONS = Object.freeze(Object.values(PERMISSION));

// What a layer may ever hold, which is the same matrix as the layer gate.
// `admin` appears in no layer, so no traveler can hold it: administration is
// the operator's, and a traveler that could grant itself permission would
// make the rest of this decoration.
export const LAYER_PERMISSIONS = Object.freeze({
  packs: Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]),
  adapters: Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]),
  connectors: Object.freeze([PERMISSION.OBSERVE, PERMISSION.DIAL]),
  srv: Object.freeze([PERMISSION.OBSERVE, PERMISSION.DIAL, PERMISSION.HOLD, PERMISSION.SCHEDULE]),
  services: Object.freeze([PERMISSION.OBSERVE, PERMISSION.HOLD, PERMISSION.SCHEDULE]),
});

const key = (kind, id) => `${kind}:${id}`;

export function createFabric() {
  const objects = new Map();
  const groups = new Map();
  const travelers = new Map();

  const assertObject = (objectKey) => {
    if (!objects.has(objectKey)) refuse('unknown_object', objectKey);
    return objectKey;
  };

  // Includes must already exist, so a cycle cannot be built through this
  // door and the guard below is defensive rather than load-bearing. It stays
  // because resolve() recurses, and a stack overflow is a bad way to find out
  // that the data model changed.
  const resolve = (groupId, seen = []) => {
    if (!groups.has(groupId)) refuse('unknown_group', groupId);
    if (seen.includes(groupId)) refuse('group_cycle', [...seen, groupId].join(' -> '));

    const group = groups.get(groupId);
    const permissions = new Set(group.permissions);
    const reach = new Set(group.objects);
    for (const included of group.includes) {
      const nested = resolve(included, [...seen, groupId]);
      for (const permission of nested.permissions) permissions.add(permission);
      for (const objectKey of nested.objects) reach.add(objectKey);
    }
    return { permissions, objects: reach };
  };

  const fabric = {
    object({ kind, id }) {
      if (!OBJECT_KINDS.includes(kind)) refuse('unknown_object', `kind ${kind}`);
      if (typeof id !== 'string' || id.length === 0) refuse('unknown_object', `kind ${kind} needs an id`);
      const objectKey = key(kind, id);
      if (objects.has(objectKey)) refuse('duplicate_object', objectKey);
      objects.set(objectKey, Object.freeze({ kind, id }));
      return objectKey;
    },

    group({ id, permissions = [], objects: reach = [], includes = [] }) {
      if (typeof id !== 'string' || id.length === 0) refuse('unknown_group', 'a group needs an id');
      if (groups.has(id)) refuse('duplicate_group', id);

      for (const permission of permissions) {
        if (permission === '*') refuse('wildcard_grant', `${id} asks for every permission`);
        if (!PERMISSIONS.includes(permission)) refuse('unknown_permission', `${id}: ${permission}`);
      }
      for (const objectKey of reach) {
        if (objectKey === '*') refuse('wildcard_grant', `${id} asks for every object`);
        assertObject(objectKey);
      }
      for (const included of includes) {
        if (!groups.has(included)) refuse('unknown_group', `${id} includes ${included}`);
      }

      groups.set(id, Object.freeze({
        id,
        permissions: Object.freeze([...new Set(permissions)]),
        objects: Object.freeze([...new Set(reach)]),
        includes: Object.freeze([...new Set(includes)]),
      }));
      return id;
    },

    // A traveler is a module instance that has been let in. A tenant is not a
    // traveler: a tenant is one group membership shared by the travelers that
    // act for it, one per layer, which is how a tenant ends up with the right
    // authority in each layer and never with a layer's authority it lacks.
    //
    // A traveler's authority is
    // the union of its groups, intersected with what its layer may hold, and
    // a group that grants beyond the layer is refused rather than trimmed:
    // trimming would leave the group author believing in a permission that
    // does not exist.
    init({ id, layer, groups: membership = [] }) {
      if (typeof id !== 'string' || id.length === 0) refuse('unknown_traveler', 'a traveler needs an id');
      if (travelers.has(id)) refuse('duplicate_traveler', id);
      if (!LAYERS.includes(layer)) refuse('unknown_layer', String(layer));

      const allowed = LAYER_PERMISSIONS[layer];
      const permissions = new Set();
      const reach = new Set();

      for (const groupId of membership) {
        const resolved = resolve(groupId);
        for (const permission of resolved.permissions) {
          if (!allowed.includes(permission)) {
            refuse('layer_permission', `${id} in ${layer} cannot hold ${permission} from ${groupId}`);
          }
          permissions.add(permission);
        }
        for (const objectKey of resolved.objects) reach.add(objectKey);
      }

      const traveler = Object.freeze({
        id,
        layer,
        groups: Object.freeze([...membership]),
        permissions: Object.freeze([...permissions].sort()),
        objects: Object.freeze([...reach].sort()),

        may(permission, objectKey) {
          const live = travelers.get(id);
          if (!live || live.stopped) return false;
          return permissions.has(permission) && reach.has(objectKey);
        },

        assert(permission, objectKey) {
          const live = travelers.get(id);
          if (!live || live.stopped) refuse('revoked', id);
          if (!permissions.has(permission)) {
            refuse('not_granted', `${id} has no ${permission} at ${layer}`);
          }
          if (!reach.has(objectKey)) refuse('not_granted', `${id} has no ${permission} on ${objectKey}`);
          return true;
        },
      });

      travelers.set(id, { traveler, stopped: false, layer, groups: [...membership] });
      return traveler;
    },

    stop(id) {
      const live = travelers.get(id);
      if (!live) refuse('unknown_traveler', id);
      live.stopped = true;
      return { ok: true, verb: 'stop', id };
    },

    inspect() {
      return {
        objects: [...objects.keys()].sort(),
        groups: [...groups.values()]
          .map((group) => ({
            id: group.id,
            permissions: [...group.permissions].sort(),
            objects: [...group.objects].sort(),
            includes: [...group.includes].sort(),
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
        travelers: [...travelers.values()]
          .map((live) => ({
            id: live.traveler.id,
            layer: live.layer,
            groups: [...live.groups].sort(),
            permissions: [...live.traveler.permissions],
            objects: [...live.traveler.objects],
            running: !live.stopped,
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
      };
    },
  };

  return fabric;
}
