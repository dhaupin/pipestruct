import { LAYERS } from './layers.mjs';
import { refuse, show } from './refusals.mjs';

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
// A schema is loaded into the registry rather than trusted from the
// contribution, so a manifest is checked against a shape the operator put
// there. The vocabulary is deliberately structural: this is not a validation
// library, it is the smallest thing that can say "a pack manifest has a name
// that is a string and an entry that is a string".
export const TYPES = Object.freeze(['string', 'number', 'boolean', 'object', 'array']);

const matches = (type, value) => {
  switch (type) {
    case 'string': return typeof value === 'string';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'object': return value !== null && typeof value === 'object' && !Array.isArray(value);
    case 'array': return Array.isArray(value);
    default: return false;
  }
};

export const LAYER_PERMISSIONS = Object.freeze({
  packs: Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]),
  adapters: Object.freeze([PERMISSION.OBSERVE, PERMISSION.DECIDE]),
  connectors: Object.freeze([PERMISSION.OBSERVE, PERMISSION.DIAL]),
  srv: Object.freeze([PERMISSION.OBSERVE, PERMISSION.DIAL, PERMISSION.HOLD, PERMISSION.SCHEDULE]),
  services: Object.freeze([PERMISSION.OBSERVE, PERMISSION.HOLD, PERMISSION.SCHEDULE]),
});

const key = (kind, id) => `${kind}:${id}`;

// A registry is a document, and a document arrives from a file. A field that
// should be a list and is null reached a `for...of` and left as a TypeError,
// which is a stack trace where the caller was promised a refusal code.
const assertList = (value, where) => {
  if (!Array.isArray(value)) refuse('schema_violation', `${where} is a list`);
  return value;
};

// An absent list is a document that does not carry that section; a null list is
// a document that wrote the section and wrote it wrong. `?? []` turned both
// into "none", so a registry with `"groups": null` loaded no groups and said
// nothing, which is the fail-open shape this gate exists to refuse.
const optionalList = (value, where) => (value === undefined ? [] : assertList(value, where));

const assertShape = (value, where) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    refuse('schema_violation', `${where} is an object`);
  }
  return value;
};

// A declaration is caller data, and a getter that throws is a refusal rather
// than a TypeError out of the reader. The copy is what the validator reads.
const copyShape = (value, where) => {
  const shape = assertShape(value, where);
  try {
    return { ...shape };
  } catch (error) {
    refuse('schema_violation', `${where} could not be read: ${show(error)}`);
  }
};

export function createFabric() {
  const objects_ = new Map();
  const groups_ = new Map();
  const travelers = new Map();
  const schemas_ = new Map();

  const assertObject = (objectKey) => {
    if (!objects_.has(objectKey)) refuse('unknown_object', objectKey);
    return objectKey;
  };

  // Includes must already exist, so a cycle cannot be built through this
  // door and the guard below is defensive rather than load-bearing. It stays
  // because resolve() recurses, and a stack overflow is a bad way to find out
  // that the data model changed.
  const resolve = (groupId, seen = []) => {
    if (!groups_.has(groupId)) refuse('unknown_group', groupId);
    if (seen.includes(groupId)) refuse('group_cycle', [...seen, groupId].join(' -> '));

    const group = groups_.get(groupId);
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
    object(declaration) {
      const { kind, id } = copyShape(declaration, 'an object declaration');
      if (!OBJECT_KINDS.includes(kind)) refuse('unknown_object', `kind ${show(kind)}`);
      if (typeof id !== 'string' || id.length === 0) refuse('unknown_object', `kind ${show(kind)} needs an id`);
      const objectKey = key(kind, id);
      if (objects_.has(objectKey)) refuse('duplicate_object', objectKey);
      objects_.set(objectKey, Object.freeze({ kind, id }));
      return objectKey;
    },

    group(declaration) {
      const { id, permissions = [], objects: reach = [], includes = [] } = copyShape(declaration, 'a group');
      if (typeof id !== 'string' || id.length === 0) refuse('unknown_group', 'a group needs an id');
      if (groups_.has(id)) refuse('duplicate_group', id);
      assertList(permissions, `${id}.permissions`);
      assertList(reach, `${id}.objects`);
      assertList(includes, `${id}.includes`);

      for (const permission of permissions) {
        if (permission === '*') refuse('wildcard_grant', `${id} asks for every permission`);
        if (!PERMISSIONS.includes(permission)) refuse('unknown_permission', `${id}: ${show(permission)}`);
      }
      for (const objectKey of reach) {
        if (objectKey === '*') refuse('wildcard_grant', `${id} asks for every object`);
        assertObject(objectKey);
      }
      for (const included of includes) {
        if (!groups_.has(included)) refuse('unknown_group', `${id} includes ${show(included)}`);
      }

      groups_.set(id, Object.freeze({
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
    init(declaration) {
      const { id, layer, groups: membership = [] } = copyShape(declaration, 'a traveler');
      if (typeof id !== 'string' || id.length === 0) refuse('unknown_traveler', 'a traveler needs an id');
      if (travelers.has(id)) refuse('duplicate_traveler', id);
      if (!LAYERS.includes(layer)) refuse('unknown_layer', show(layer));
      assertList(membership, `${id}.groups`);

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
            refuse('not_granted', `${id} has no ${show(permission)} at ${layer}`);
          }
          if (!reach.has(objectKey)) refuse('not_granted', `${id} has no ${show(permission)} on ${show(objectKey)}`);
          return true;
        },
      });

      travelers.set(id, { traveler, stopped: false, layer, groups: [...membership] });
      return traveler;
    },

    // A schema is registered before a contribution arrives, so the registry
    // decides what a valid manifest looks like rather than the manifest
    // deciding for itself.
    schema(declaration) {
      const { id, version = 1, required = [], fields = {} } = copyShape(declaration, 'a schema');
      if (typeof id !== 'string' || id.length === 0) refuse('unknown_schema', 'a schema needs an id');
      if (!Number.isInteger(version) || version < 1) {
        refuse('unknown_schema', `${id}: a schema version is a positive whole number, got ${show(version)}`);
      }
      const name = `${id}/${version}`;
      if (schemas_.has(name)) refuse('duplicate_schema', name);
      assertList(required, `${name}.required`);
      assertShape(fields, `${name}.fields`);

      for (const [field, type] of Object.entries(fields)) {
        if (!TYPES.includes(type)) refuse('unknown_type', `${name}.${field}: ${show(type)}`);
      }
      for (const field of required) {
        if (typeof field !== 'string' || field.length === 0) {
          refuse('schema_violation', `${name} required names are non-empty strings`);
        }
        if (!Object.prototype.hasOwnProperty.call(fields, field)) {
          refuse('schema_violation', `${name} requires ${field} but does not declare it`);
        }
      }

      schemas_.set(name, Object.freeze({
        name,
        required: Object.freeze([...required]),
        fields: Object.freeze({ ...fields }),
      }));
      return name;
    },

    validate(declaration) {
      const { schema, value } = copyShape(declaration, 'a validation');
      const name = typeof schema === 'string' ? schema : show(schema);
      const shape = schemas_.get(name);
      if (!shape) refuse('unknown_schema', name);
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        refuse('schema_violation', `${name}: value is not an object`);
      }
      const present = (field) => {
        try {
          return Object.prototype.hasOwnProperty.call(value, field);
        } catch (error) {
          refuse('schema_violation', `${name}: ${field} could not be read: ${show(error)}`);
        }
      };
      for (const field of shape.required) {
        if (!present(field)) {
          refuse('schema_violation', `${name}: missing ${field}`);
        }
      }
      for (const [field, type] of Object.entries(shape.fields)) {
        if (!present(field)) continue;
        let fieldValue;
        try {
          fieldValue = value[field];
        } catch (error) {
          refuse('schema_violation', `${name}: ${field} could not be read: ${show(error)}`);
        }
        if (!matches(type, fieldValue)) {
          refuse('schema_violation', `${name}: ${field} is not ${type}`);
        }
      }
      return true;
    },

    // A registry is a document. Loading one goes through the same checks as
    // declaring by hand, so a shipped registry cannot arrive with a grant the
    // vocabulary does not allow.
    load(request) {
      const { document } = copyShape(request, 'a registry load');
      const ownDocument = copyShape(document, 'registry document');
      const schemas = optionalList(ownDocument.schemas, 'the registry schemas');
      const objects = optionalList(ownDocument.objects, 'the registry objects');
      const groups = optionalList(ownDocument.groups, 'the registry groups');
      // A document is loaded whole or not at all. Applying it one declaration
      // at a time left every earlier object, group and schema in place when a
      // later one was refused, so a caller that caught the refusal held a
      // fabric nobody approved. The snapshot is restored on the way out.
      const before = {
        schemas: new Map(schemas_),
        objects: new Map(objects_),
        groups: new Map(groups_),
      };
      const restore = (map, saved) => {
        map.clear();
        for (const [name, value] of saved) map.set(name, value);
      };
      try {
        for (const shape of schemas) fabric.schema(shape);
        for (const object of objects) fabric.object(object);
        for (const group of groups) fabric.group(group);
      } catch (error) {
        restore(schemas_, before.schemas);
        restore(objects_, before.objects);
        restore(groups_, before.groups);
        throw error;
      }
      return fabric;
    },

    stop(id) {
      const live = travelers.get(id);
      if (!live) refuse('unknown_traveler', id);
      live.stopped = true;
      return { ok: true, verb: 'stop', id };
    },

    inspect() {
      return {
        objects: [...objects_.keys()].sort(),
        groups: [...groups_.values()]
          .map((group) => ({
            id: group.id,
            permissions: [...group.permissions].sort(),
            objects: [...group.objects].sort(),
            includes: [...group.includes].sort(),
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
        schemas: [...schemas_.keys()].sort(),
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

  return Object.freeze(fabric);
}
