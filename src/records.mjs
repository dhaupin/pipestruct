import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { refuse } from './refusals.mjs';
import { fromJSON } from './trace.mjs';

// A trace is a receipt, and `.this` already has a shape for one: a record is
// `{ id, kind, subject, producer, at, payload, meta }`, the id names the hash of
// the body it points at, and `meta.moved` names the hash of what moved. That is
// the same claim pipestruct's trace makes - "this happened, here is the hash of
// it" - so a trace can be carried into a `.this` tree without a translation
// layer and without trusting a server.
//
// The shapes are closed: `.this` refuses a record with an extra key, and so does
// this file. A record that carries a field nobody reads is a field that will
// drift.
export const RECORD_KEYS = Object.freeze(['id', 'kind', 'subject', 'producer', 'at', 'payload', 'meta', 'refs']);
export const PAYLOAD_KEYS = Object.freeze(['sha256', 'mediaType', 'location']);
export const RECEIPT_META_KEYS = Object.freeze(['action', 'moved', 'by']);

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const assertKeys = (object, allowed, where) => {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) refuse('schema_violation', `${where} carries ${key}, which is not in the record shape`);
  }
  for (const key of allowed) {
    if (key !== 'refs' && !(key in object)) refuse('schema_violation', `${where} is missing ${key}`);
  }
};

export function assertRecord(record) {
  if (!record || typeof record !== 'object') refuse('schema_violation', 'a record is an object');
  assertKeys(record, RECORD_KEYS, 'the record');
  if (typeof record.kind !== 'string' || record.kind.length === 0) refuse('schema_violation', 'a record names its kind');
  if (!new RegExp(`^sha256:[a-f0-9]+:${record.kind}$`).test(record.id)) {
    refuse('schema_violation', `a ${record.kind} id is sha256:<hash>:${record.kind}, got ${record.id}`);
  }
  if (typeof record.subject !== 'string' || record.subject.length === 0) refuse('schema_violation', 'a record names its subject');
  if (typeof record.producer !== 'string' || record.producer.length === 0) refuse('schema_violation', 'a record names its producer');
  if (Number.isNaN(Date.parse(record.at))) refuse('schema_violation', `a record is dated, got ${record.at}`);
  assertKeys(record.payload, PAYLOAD_KEYS, 'the payload');
  if (record.payload.mediaType !== undefined && typeof record.payload.mediaType !== 'string') {
    refuse('schema_violation', 'a payload mediaType is a string');
  }
  assertKeys(record.meta, RECEIPT_META_KEYS, 'the meta');
  for (const key of RECEIPT_META_KEYS) {
    if (typeof record.meta[key] !== 'string' || record.meta[key].length === 0) {
      refuse('schema_violation', `a receipt meta names its ${key}`);
    }
  }
  if (record.refs !== undefined && !Array.isArray(record.refs)) refuse('schema_violation', 'refs is a list');
  return record;
}

// A run's action is the most severe thing it did, because a receipt that says
// "forward" for a run that dropped an event is a receipt that lies. The order is
// severity, not frequency: a drop outranks a defer, which outranks a degrade.
const SEVERITY = Object.freeze(['drop', 'defer', 'degrade', 'merge', 'forward']);

export function actionOf(trace) {
  const actions = new Set(trace.entries.filter((entry) => entry.phase === 'plan').map((entry) => entry.action));
  return SEVERITY.find((action) => actions.has(action)) ?? 'forward';
}

/**
 * Turn a trace file into a `.this` receipt record: the body is the trace, so the
 * hash in the id is the hash of the trace and `meta.moved` is the same hash.
 *
 * @param {string} path a trace file written by `pipestruct run`
 * @param {{by?: string, producer?: string, at?: string, location?: string}} [options]
 */
export function receiptFor(path, { by = 'pipestruct', producer = 'pipestruct', at = new Date().toISOString(), location = null } = {}) {
  if (typeof path !== 'string' || path.length === 0) refuse('bad_usage', 'receiptFor needs a trace path');
  if (!existsSync(path)) refuse('trace_missing', `${path} is not a file`);
  const bytes = readFileSync(path);
  const trace = fromJSON(JSON.parse(bytes.toString('utf8')));
  const hash = sha256(bytes);
  return assertRecord({
    id: `sha256:${hash}:receipt`,
    kind: 'receipt',
    subject: String(trace.pipe ?? 'unknown'),
    producer: String(producer),
    at,
    payload: { sha256: hash, mediaType: 'application/json', location: location ?? path },
    meta: { action: actionOf(trace), moved: hash, by: String(by) },
  });
}
