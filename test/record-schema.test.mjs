import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTION } from '../src/contract.mjs';
import { META_KEYS, PAYLOAD_KEYS, RECORD_KEYS, receiptFor } from '../src/records.mjs';
import { createTrace } from '../src/trace.mjs';

// Two readers of one vocabulary: src/records.mjs decides what a record is, and
// schemas/record.json tells every other tool. A schema that drifts from the
// validator is worse than no schema, because it is believed.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const schema = JSON.parse(readFileSync(join(root, 'schemas/record.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(root, '.this/this.json'), 'utf8'));

const byKind = (kind) => {
    const clause = schema.allOf.find((c) => c.if.properties.kind.const === kind);
    assert.ok(clause, `schemas/record.json has a clause for ${kind}`);
    return clause.then.properties.meta;
};

test('the schema declares exactly the kinds the validator knows', () => {
    assert.deepEqual([...schema.properties.kind.enum].sort(), Object.keys(META_KEYS).sort());
    for (const kind of Object.keys(META_KEYS)) {
        assert.match(`sha256:abc123:${kind}`, new RegExp(schema.properties.id.pattern), `the id pattern admits a ${kind}`);
        assert.match(`sha256:abc123:${kind}`, new RegExp(`^sha256:[a-f0-9]+:${kind}$`));
    }
    assert.doesNotMatch('sha256:abc123:tombstone', new RegExp(schema.properties.id.pattern), 'a kind pipestruct does not emit is not in the pattern');
});

test('each kind carries the meta keys the validator requires, and no others', () => {
    for (const [kind, keys] of Object.entries(META_KEYS)) {
        const meta = byKind(kind);
        assert.deepEqual([...meta.required].sort(), [...keys].sort(), `the ${kind} meta keys agree`);
        assert.equal(meta.additionalProperties, false, `the ${kind} meta is closed`);
    }
    const origin = byKind('origin');
    for (const key of origin.required) assert.equal(origin.properties[key].type, 'object', `an origin ${key} is an object, as assertObjects requires`);
    const receipt = byKind('receipt');
    for (const key of receipt.required) {
        const prop = receipt.properties[key];
        assert.ok(prop.type === 'string' || Array.isArray(prop.enum), `a receipt ${key} is a string or a closed set of them`);
    }
    const fanout = byKind('fanout');
    assert.equal(fanout.properties.attempts.type, 'integer', 'a fanout attempt count is an integer');
    assert.ok(fanout.properties.attempts.minimum >= 1, 'a fanout has at least one attempt');
    assert.deepEqual([...fanout.properties.action.enum].sort(), ['defer', 'degrade', 'drop', 'forward', 'merge'], 'a fanout action is the severity vocabulary');
});

test('the record and payload shapes are closed and required as the validator has them', () => {
    assert.deepEqual([...schema.required].sort(), RECORD_KEYS.filter((k) => k !== 'refs').sort());
    assert.equal(schema.additionalProperties, false);
    const payload = schema.$defs.payload;
    assert.deepEqual([...payload.required].sort(), PAYLOAD_KEYS.filter((k) => k !== 'mediaType').sort());
    assert.equal(payload.additionalProperties, false);
    assert.deepEqual(schema.$defs.ref.required.sort(), ['id', 'rel']);
});

test('a record the engine emits fits the schema it ships', () => {
    const trace = createTrace({ pipe: 'pipe-write-coalesce', tier: 'staging' });
    trace.plan({ event: 'e1', class: 'serial', seq: 0, action: ACTION.FORWARD });
    trace.settle('e1', { action: ACTION.FORWARD });
    const path = join(mkdtempSync(join(tmpdir(), 'pipestruct-record-schema-')), 'trace.json');
    writeFileSync(path, JSON.stringify(trace.toJSON(), null, 2));
    const record = receiptFor(path, { at: '2026-12-19T00:00:00.000Z', by: 'dhaupin', location: 'private/receipts/run.json' });
    for (const key of Object.keys(record)) assert.ok(Object.hasOwn(schema.properties, key), `the schema knows the ${key} field`);
    for (const key of Object.keys(record.payload)) assert.ok(Object.hasOwn(schema.$defs.payload.properties, key), `the schema knows payload.${key}`);
    const meta = byKind(record.kind);
    for (const key of Object.keys(record.meta)) assert.ok(meta.properties[key], `the schema knows ${record.kind}.meta.${key}`);
    assert.match(record.at, /^\d{4}-\d{2}-\d{2}T/, 'a date-time the schema format admits');
});

test('the .this manifest declares every kind this tree emits, with a schema on disk', () => {
    assert.match(manifest.spec, /^\d+\.\d+\.\d+$/, 'the manifest names the spec version it adopted');
    assert.deepEqual([...manifest.states].sort(), ['local', 'private', 'public', 'staging']);
    assert.deepEqual(Object.keys(manifest.kinds).sort(), Object.keys(META_KEYS).sort(), 'the manifest and the engine agree on the kinds');
    for (const [kind, decl] of Object.entries(manifest.kinds)) {
        assert.ok(decl.purpose && decl.purpose.length > 0, `${kind} names its purpose`);
        assert.ok(existsSync(join(root, decl.schema)), `${kind} points at a schema that exists (${decl.schema})`);
    }
    for (const doc of ['identity.md', 'guidance.md', 'scope.md']) {
        assert.ok(existsSync(join(root, '.this/private', doc)), `.this/private/${doc} exists`);
    }
});
