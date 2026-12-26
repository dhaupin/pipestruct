import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ACTION, OP_CLASS, VERDICT, decision } from '../src/contract.mjs';
import { LAYER, LAYERS } from '../src/layers.mjs';
import { LAYER_PERMISSIONS, PERMISSION, createFabric } from '../src/fabric.mjs';
import { runPipe } from '../src/harness.mjs';
import { createBudget } from '../src/levers.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';

const code = (expected) => (error) => error instanceof PipeRefusal && error.code === expected;

const pack = {
  id: 'demo',
  decide: ({ event }) => decision({ verdict: VERDICT.HELD, action: ACTION.FORWARD, reason: 'plain', key: event.key }),
};

const event = () => ({ id: 'e1', key: 'k', class: OP_CLASS.SERIAL, seq: 0, payload: null });

const run = (options = {}) =>
  runPipe({
    pack,
    events: [event()],
    rendering: resolveRendering(createRenderings(), 'virtual', { tier: 'private' }),
    budget: createBudget(5),
    tier: 'private',
    ...options,
  });

function wired() {
  const fabric = createFabric();
  fabric.object({ kind: 'pipe', id: 'demo' });
  fabric.object({ kind: 'repo', id: 'dhaupin/vant' });
  return fabric;
}

test('an object is declared once, with a known kind', () => {
  const fabric = wired();
  assert.equal(fabric.object({ kind: 'secret', id: 'forge-token' }), 'secret:forge-token');
  assert.throws(() => fabric.object({ kind: 'widget', id: 'x' }), code('unknown_object'));
  assert.throws(() => fabric.object({ kind: 'pipe', id: 'demo' }), code('duplicate_object'));
});

test('a group cannot name a permission, an object or a wildcard that does not exist', () => {
  const fabric = wired();
  assert.throws(() => fabric.group({ id: 'g', permissions: ['write'] }), code('unknown_permission'));
  assert.throws(() => fabric.group({ id: 'g', permissions: ['*'], objects: ['pipe:demo'] }), code('wildcard_grant'));
  assert.throws(() => fabric.group({ id: 'g', objects: ['*'] }), code('wildcard_grant'));
  assert.throws(() => fabric.group({ id: 'g', objects: ['repo:nope'] }), code('unknown_object'));
  assert.throws(() => fabric.group({ id: 'g', includes: ['missing'] }), code('unknown_group'));
});

test('groups compose, and a cycle is unrepresentable rather than merely detected', () => {
  const fabric = wired();
  fabric.group({ id: 'reader', permissions: ['observe'], objects: ['pipe:demo'] });
  fabric.group({ id: 'writer', permissions: ['decide'], objects: ['pipe:demo'], includes: ['reader'] });

  const traveler = fabric.init({ id: 'p1', layer: LAYER.PACKS, groups: ['writer'] });
  assert.deepEqual(traveler.permissions, ['decide', 'observe']);

  // An include must already exist, so a group can never point forward to
  // itself and a cycle cannot be built through this door.
  assert.throws(() => fabric.group({ id: 'forward', includes: ['later'] }), code('unknown_group'));
  assert.throws(() => fabric.group({ id: 'self', includes: ['self'] }), code('unknown_group'));
});

test('a group that grants beyond the layer is refused, not trimmed', () => {
  const fabric = wired();
  fabric.group({ id: 'ops', permissions: ['observe', 'dial'], objects: ['repo:dhaupin/vant'] });
  assert.throws(
    () => fabric.init({ id: 'p1', layer: LAYER.PACKS, groups: ['ops'] }),
    code('layer_permission'),
  );
  const connector = fabric.init({ id: 'c1', layer: LAYER.CONNECTORS, groups: ['ops'] });
  assert.deepEqual(connector.permissions, ['dial', 'observe']);
});

test('no layer can hold admin, so no traveler can grant itself anything', () => {
  const fabric = wired();
  fabric.group({ id: 'root', permissions: ['admin'], objects: ['pipe:demo'] });
  for (const layer of LAYERS) {
    assert.throws(
      () => fabric.init({ id: `t-${layer}`, layer, groups: ['root'] }),
      code('layer_permission'),
      `${layer} accepted admin`,
    );
    assert.ok(!LAYER_PERMISSIONS[layer].includes(PERMISSION.ADMIN));
  }
});

test('a traveler holds a permission and an object together, never either alone', () => {
  const fabric = wired();
  fabric.group({ id: 'pipe-only', permissions: ['observe'], objects: ['pipe:demo'] });
  const traveler = fabric.init({ id: 'p1', layer: LAYER.PACKS, groups: ['pipe-only'] });

  assert.equal(traveler.may('observe', 'pipe:demo'), true);
  assert.equal(traveler.may('observe', 'repo:dhaupin/vant'), false, 'object not granted');
  assert.equal(traveler.may('decide', 'pipe:demo'), false, 'permission not granted');
  assert.throws(() => traveler.assert('observe', 'repo:dhaupin/vant'), code('not_granted'));
  assert.throws(() => traveler.assert('decide', 'pipe:demo'), code('not_granted'));
  assert.throws(() => traveler.assert(Symbol('observe'), 'pipe:demo'), code('not_granted'));
  assert.throws(() => traveler.assert('observe', Symbol('pipe:demo')), code('not_granted'));
});

test('a stopped traveler is revoked, and may returns false rather than throwing', () => {
  const fabric = wired();
  fabric.group({ id: 'g', permissions: ['decide'], objects: ['pipe:demo'] });
  const traveler = fabric.init({ id: 'p1', layer: LAYER.PACKS, groups: ['g'] });

  assert.equal(traveler.may('decide', 'pipe:demo'), true);
  fabric.stop('p1');
  assert.equal(traveler.may('decide', 'pipe:demo'), false);
  assert.throws(() => traveler.assert('decide', 'pipe:demo'), code('revoked'));
});

test('the inspection is sorted, so two registries can be diffed', () => {
  const fabric = wired();
  fabric.group({ id: 'b', permissions: ['observe'], objects: ['pipe:demo'] });
  fabric.group({ id: 'a', permissions: ['decide'], objects: ['pipe:demo'] });
  fabric.init({ id: 'z', layer: LAYER.PACKS, groups: ['a'] });

  const seen = fabric.inspect();
  assert.deepEqual(seen.objects, ['pipe:demo', 'repo:dhaupin/vant']);
  assert.deepEqual(seen.groups.map((g) => g.id), ['a', 'b']);
  assert.deepEqual(seen.travelers.map((t) => t.id), ['z']);
  assert.equal(seen.travelers[0].running, true);
});

test('under a fabric, a pipe with no traveler does not run', () => {
  const fabric = wired();
  assert.throws(() => run({ fabric }), code('unknown_traveler'));
});

test('under a fabric, a traveler without decide on the pipe does not run', () => {
  const fabric = wired();
  fabric.group({ id: 'watcher', permissions: ['observe'], objects: ['pipe:demo'] });
  const traveler = fabric.init({ id: 'p1', layer: LAYER.PACKS, groups: ['watcher'] });
  assert.throws(() => run({ fabric, traveler }), code('not_granted'));
});

test('a granted traveler runs the pipe and the receipts are unchanged', () => {
  const fabric = wired();
  fabric.group({ id: 'runner', permissions: ['observe', 'decide'], objects: ['pipe:demo'] });
  const traveler = fabric.init({ id: 'p1', layer: LAYER.PACKS, groups: ['runner'] });

  const managed = run({ fabric, traveler });
  const unmanaged = run();

  // Provenance is not a permission: the decision and the effect are the same
  // either way. The only field that may differ is who the receipt names.
  const withoutAttribution = (receipts) => receipts.map(({ attribution, ...rest }) => rest);
  assert.deepEqual(withoutAttribution(managed.receipts), withoutAttribution(unmanaged.receipts));
  assert.equal(managed.receipts[0].attribution.consumer, 'p1');
  assert.equal(unmanaged.receipts[0].attribution.consumer, unmanaged.receipts[0].pipe);
});

test('the three sizes are the same mechanism: a gate observes, a firewall decides, a mesh scopes', () => {
  const fabric = createFabric();
  fabric.object({ kind: 'pipe', id: 'demo' });
  fabric.object({ kind: 'pipe', id: 'other' });
  fabric.object({ kind: 'repo', id: 'acme/one' });
  fabric.object({ kind: 'repo', id: 'acme/two' });

  // A gate: observe only, nothing may run.
  fabric.group({ id: 'gate', permissions: ['observe'], objects: ['pipe:demo', 'pipe:other'] });
  const gate = fabric.init({ id: 'gate-1', layer: LAYER.PACKS, groups: ['gate'] });
  assert.throws(() => run({ fabric, traveler: gate }), code('not_granted'));

  // A firewall: decide on one pipe, and one repo to dial.
  fabric.group({ id: 'wall', permissions: ['observe', 'decide'], objects: ['pipe:demo'] });
  fabric.group({ id: 'wall-egress', permissions: ['dial'], objects: ['repo:acme/one'] });
  const wall = fabric.init({ id: 'wall-1', layer: LAYER.PACKS, groups: ['wall'] });
  const wallEgress = fabric.init({ id: 'wall-egress', layer: LAYER.CONNECTORS, groups: ['wall-egress'] });

  assert.equal(run({ fabric, traveler: wall }).receipts.length, 1);
  assert.equal(wallEgress.may('dial', 'repo:acme/one'), true);
  assert.equal(wallEgress.may('dial', 'repo:acme/two'), false);

  // A mesh: a tenant is one group membership shared by the travelers that
  // act for it, one per layer, and the two tenants cannot reach each other.
  fabric.group({ id: 'tenant-a', permissions: ['observe', 'decide'], objects: ['pipe:demo'] });
  fabric.group({ id: 'tenant-a-egress', permissions: ['dial'], objects: ['repo:acme/one'] });
  fabric.group({ id: 'tenant-b-egress', permissions: ['dial'], objects: ['repo:acme/two'] });

  const aPack = fabric.init({ id: 'a-pack', layer: LAYER.PACKS, groups: ['tenant-a'] });
  const aDial = fabric.init({ id: 'a-dial', layer: LAYER.CONNECTORS, groups: ['tenant-a-egress'] });
  const bDial = fabric.init({ id: 'b-dial', layer: LAYER.CONNECTORS, groups: ['tenant-b-egress'] });

  assert.equal(run({ fabric, traveler: aPack }).receipts.length, 1);
  assert.equal(aDial.may('dial', 'repo:acme/one'), true);
  assert.equal(aDial.may('dial', 'repo:acme/two'), false, 'tenant a reached tenant b');
  assert.equal(bDial.may('dial', 'repo:acme/one'), false, 'tenant b reached tenant a');
  assert.equal(aPack.may('decide', 'pipe:other'), false, 'a pack decided outside its pipe');
  // A layer cannot be talked into a permission it does not hold, which is why
  // a server never decides and a pack never dials, at any tenant size.
  assert.throws(
    () => fabric.init({ id: 'a-srv', layer: LAYER.SRV, groups: ['tenant-a'] }),
    code('layer_permission'),
  );
});

test('a schema is loaded by the operator, and a contribution is checked against it', () => {
  const fabric = wired();
  const name = fabric.schema({
    id: 'pack',
    version: 1,
    required: ['name', 'entry'],
    fields: { name: 'string', entry: 'string', description: 'string', version: 'string' },
  });
  assert.equal(name, 'pack/1');

  assert.equal(fabric.validate({ schema: 'pack/1', value: { name: 'p', entry: 'index.js' } }), true);

  assert.throws(
    () => fabric.validate({ schema: 'pack/1', value: { name: 'p' } }),
    (error) => code('schema_violation')(error) && /missing entry/.test(error.message),
  );
  assert.throws(
    () => fabric.validate({ schema: 'pack/1', value: { name: 7, entry: 'index.js' } }),
    (error) => code('schema_violation')(error) && /name is not string/.test(error.message),
  );
  assert.throws(
    () => fabric.validate({ schema: 'pack/1', value: [] }),
    code('schema_violation'),
  );
});

test('an unregistered schema is refused rather than skipped', () => {
  const fabric = wired();
  assert.throws(() => fabric.validate({ schema: 'pack/9', value: {} }), code('unknown_schema'));
});

test('a schema that contradicts itself or uses an unknown type is refused', () => {
  const fabric = wired();
  assert.throws(() => fabric.schema({ id: 'a', fields: { x: 'integer' } }), code('unknown_type'));
  assert.throws(
    () => fabric.schema({ id: 'b', required: ['x'], fields: {} }),
    code('schema_violation'),
  );
  fabric.schema({ id: 'c', version: 1, fields: { x: 'string' } });
  assert.throws(() => fabric.schema({ id: 'c', version: 1, fields: { x: 'string' } }), code('duplicate_schema'));
  for (const version of [0, -1, 1.5, '1', null]) {
    assert.throws(() => fabric.schema({ id: 'versioned', version, fields: {} }), code('unknown_schema'));
  }
  assert.throws(
    () => fabric.validate({ schema: Object.create(null), value: {} }),
    code('unknown_schema'),
  );
});

test('a schema checks own fields, not the prototype chain', () => {
  const fabric = wired();
  fabric.schema({ id: 'strict', required: ['toString'], fields: { toString: 'string' } });
  assert.throws(
    () => fabric.validate({ schema: 'strict/1', value: {} }),
    (error) => code('schema_violation')(error) && /missing toString/.test(error.message),
  );
  assert.equal(fabric.validate({ schema: 'strict/1', value: { toString: 'x' } }), true);

  const protoFields = JSON.parse('{"__proto__":"string"}');
  fabric.schema({ id: 'proto', required: ['__proto__'], fields: protoFields });
  assert.throws(
    () => fabric.validate({ schema: 'proto/1', value: {} }),
    (error) => code('schema_violation')(error) && /missing __proto__/.test(error.message),
  );
  assert.equal(fabric.validate({ schema: 'proto/1', value: JSON.parse('{"__proto__":"x"}') }), true);
});

test('a registry is a document, and loading one goes through the same checks', () => {
  const fabric = createFabric();
  fabric.load({
    document: {
      schemas: [{ id: 'pack', version: 1, required: ['name'], fields: { name: 'string' } }],
      objects: [{ kind: 'pipe', id: 'demo' }, { kind: 'repo', id: 'acme/one' }],
      groups: [{ id: 'ops', permissions: ['observe', 'decide'], objects: ['pipe:demo'] }],
    },
  });

  assert.deepEqual(fabric.inspect().schemas, ['pack/1']);
  assert.deepEqual(fabric.inspect().objects, ['pipe:demo', 'repo:acme/one']);

  const traveler = fabric.init({ id: 'p1', layer: LAYER.PACKS, groups: ['ops'] });
  assert.equal(traveler.may('decide', 'pipe:demo'), true);

  // A shipped registry cannot arrive with a grant the vocabulary forbids.
  assert.throws(
    () => createFabric().load({
      document: { objects: [{ kind: 'pipe', id: 'demo' }], groups: [{ id: 'g', permissions: ['*'], objects: ['pipe:demo'] }] },
    }),
    code('wildcard_grant'),
  );
  assert.throws(
    () => createFabric().load({
      document: { objects: [{ kind: 'pipe', id: 'demo' }], groups: [{ id: 'g', permissions: ['observe'], objects: ['pipe:other'] }] },
    }),
    code('unknown_object'),
  );
});

test('a registry load that refuses leaves no partial authority behind', () => {
  const fabric = createFabric();
  assert.throws(
    () => fabric.load({
      document: {
        objects: [{ kind: 'pipe', id: 'demo' }],
        groups: [
          { id: 'good', permissions: ['observe'], objects: ['pipe:demo'] },
          { id: 'bad', permissions: ['*'], objects: ['pipe:demo'] },
        ],
      },
    }),
    code('wildcard_grant'),
  );
  assert.deepEqual(fabric.inspect().objects, [], 'the object before the bad group was rolled back');
  assert.deepEqual(fabric.inspect().groups, [], 'the good group before the bad one was rolled back');
});

test('the shipped manifests satisfy the schema the gate loads', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const fabric = createFabric();
  fabric.schema({
    id: 'pack',
    version: 1,
    required: ['schemaVersion', 'name', 'entry'],
    fields: { schemaVersion: 'number', name: 'string', entry: 'string', description: 'string', version: 'string' },
  });

  const packs = join(root, 'packs', 'public');
  const names = readdirSync(packs);
  assert.ok(names.length >= 6);

  for (const name of names) {
    const manifest = JSON.parse(readFileSync(join(packs, name, 'pack.json'), 'utf8'));
    assert.equal(fabric.validate({ schema: 'pack/1', value: manifest }), true, name);
    assert.equal(manifest.name, name, 'a pack directory and its manifest name must agree');
  }
});

// A registry is a document, and a document can carry `null` where an object
// belongs. Destructuring it was a bare TypeError on a named entry, which is a
// stack trace where the caller was promised a refusal code. Every door that
// reads a declaration refuses the shape first.
test('a declaration that is not an object is refused, never a TypeError', () => {
  const fabric = wired();
  assert.throws(() => fabric.object(null), code('schema_violation'));
  assert.throws(() => fabric.group([]), code('schema_violation'));
  assert.throws(() => fabric.schema(null), code('schema_violation'));
  assert.throws(() => fabric.init('traveler'), code('schema_violation'));
  assert.throws(() => fabric.validate(null), code('schema_violation'));
  assert.throws(() => fabric.load(null), code('schema_violation'));

  for (const field of ['objects', 'groups', 'schemas']) {
    assert.throws(
      () => createFabric().load({ document: { [field]: [null] } }),
      code('schema_violation'),
      `a null entry in ${field} is a refusal`,
    );
  }
  assert.throws(() => createFabric().load({ document: [] }), code('schema_violation'));
});

test('a registry document with a null list is malformed, not empty', () => {
  for (const field of ['objects', 'groups', 'schemas']) {
    assert.throws(
      () => createFabric().load({ document: { [field]: null } }),
      code('schema_violation'),
      `a null ${field} list is a refusal`,
    );
  }
});

test('a grant inherited from a prototype is not a grant', () => {
  const fabric = createFabric();
  const pipe = fabric.object({ kind: 'pipe', id: 'p' });
  const inheritedGroup = Object.assign(
    Object.create({ permissions: ['decide'], objects: [pipe], includes: [] }),
    { id: 'inherited' },
  );
  fabric.group(inheritedGroup);
  const traveler = fabric.init({ id: 't', layer: 'packs', groups: ['inherited'] });
  assert.deepEqual([...traveler.permissions], [], 'an inherited permission list grants nothing');
  assert.throws(() => fabric.object(Object.create({ kind: 'pipe', id: 'q' })), code('unknown_object'));

  const inheritedTraveler = Object.assign(Object.create({ groups: ['inherited'] }), { id: 'u', layer: 'packs' });
  assert.deepEqual([...fabric.init(inheritedTraveler).groups], [], 'an inherited membership is not a membership');
});

test('a fabric is frozen, so its grants cannot be replaced after creation', () => {
  const fabric = createFabric();
  assert.throws(() => { fabric.init = () => ({ id: 'forged' }); }, TypeError);
});

test('a fabric object declaration getter that throws is schema_violation, not a TypeError', () => {
  assert.throws(
    () => createFabric().object(new Proxy({}, { ownKeys() { throw new Error('boom'); } })),
    (error) => error instanceof PipeRefusal && error.code === 'schema_violation',
  );
});

test('a fabric group declaration getter that throws is schema_violation', () => {
  assert.throws(
    () => createFabric().group(new Proxy({}, { ownKeys() { throw new Error('boom'); } })),
    (error) => error instanceof PipeRefusal && error.code === 'schema_violation',
  );
});

test('a fabric validation value whose field throws is schema_violation', () => {
  const fabric = createFabric();
  fabric.schema({ id: 'shape', fields: { name: 'string' } });
  assert.throws(
    () => fabric.validate({ schema: 'shape/1', value: new Proxy({ name: 'x' }, { get(target, key) { if (key === 'name') throw new Error('boom'); return target[key]; } }) }),
    (error) => error instanceof PipeRefusal && error.code === 'schema_violation',
  );
});

test('a value whose fields throw is a schema violation, not a stack', () => {
  const fabric = createFabric();
  fabric.schema({ id: 'gate/1', required: ['name'], fields: { name: 'string' } });
  const hostile = new Proxy({ name: 'p' }, {
    getOwnPropertyDescriptor() { throw new Error('boom'); },
  });
  assert.throws(() => fabric.validate({ schema: 'gate/1/1', value: hostile }), code('schema_violation'));
});
