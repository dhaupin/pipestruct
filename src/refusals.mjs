import { closeSync, constants, fstatSync, ftruncateSync, lstatSync, openSync, readFileSync, readSync, writeSync } from 'node:fs';

const spec = JSON.parse(
  readFileSync(new URL('../spec/refusals.json', import.meta.url), 'utf8'),
);

export const PREFIX = spec.prefix;
export const CODES = Object.freeze(Object.keys(spec.codes));
const REGISTERED = new Set(CODES);

// A field value carrying CR, LF or NUL ends the header it is in, and what
// follows arrives as a header nobody asked for. The connector validates an
// incoming etag with it; the cache validates what it stores and what it sends,
// because a response is another door into the same header.
export const UNSENDABLE = /[\u0000-\u001f\u007f]/;

export class PipeRefusal extends Error {
  constructor(code, detail) {
    // A refusal is the last door, and it must not throw while naming what it
    // refused. A Symbol or a BigInt in a template literal used to be a
    // TypeError from the error path itself.
    const text = detail === undefined || detail === null
      ? null
      : (typeof detail === 'string' ? detail : show(detail));
    const registered = REGISTERED.has(code);
    const finalCode = registered ? code : 'unregistered_code';
    const label = typeof code === 'string' ? code : show(code);
    super(
      registered
        ? `${PREFIX}${code}${text ? `: ${text}` : ''}`
        : `${PREFIX}unregistered_code: ${label}${text ? `: ${text}` : ''}`,
    );
    this.name = 'PipeRefusal';
    this.code = finalCode;
    this.registered = registered;
    this.detail = text;
  }

  toJSON() {
    return { ok: false, code: `${PREFIX}${this.code}`, detail: this.detail };
  }
}

export function refuse(code, detail) {
  throw new PipeRefusal(code, detail);
}

// A refusal names the value it refused, and the value came from a caller. A
// `JSON.stringify` on a BigInt, a cycle or a throwing getter turns the refusal
// into the stack it exists to replace, so every error path uses this instead.
export function show(value) {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'symbol') return value.toString();
  if (typeof value === 'function') return `[function ${value.name || 'anonymous'}]`;
  try {
    const json = JSON.stringify(value);
    if (json !== undefined) return json;
  } catch {
    // fall through to a safe description
  }
  try {
    return String(value);
  } catch {
    return `[unprintable ${typeof value}]`;
  }
}

// An error path is the last place that may throw. A thrown value can be a
// Symbol, a null-prototype object or a getter that throws, and a template
// literal on any of those turns the refusal into the stack it replaced.
export function errorText(error) {
  if (typeof error === 'string') return error;
  if (error !== null && typeof error === 'object') {
    try {
      if (typeof error.message === 'string') return error.message;
    } catch {
      // fall through to show()
    }
  }
  return show(error);
}

// Every public door takes an options object, and a null is not "nothing":
// destructuring it is a TypeError out of the frame that exists to refuse. The
// label is the function's name, so the refusal says which door was knocked on.
export function assertOptions(options, label) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    refuse('bad_usage', `${label} takes an options object`);
  }
  // A copy of the own fields, so a default read from a prototype is not a
  // default the caller wrote. Every door in the frame reads its options through
  // here, so this is the one place the rule can be stated once. The spread is
  // itself a read, so a throwing getter is a refusal by name rather than a
  // TypeError out of the door that exists to refuse.
  try {
    return { ...options };
  } catch (error) {
    refuse('bad_usage', `${label} options could not be read: ${errorText(error)}`);
  }
}

// A file the caller named is input, not a bug. A missing path, a directory
// where a file was asked for, and text that is not JSON are the three ways a
// named file fails, and all three are refusals with the code the verb owns -
// never a stack trace out of node:fs, which would leave the CLI exiting 1 and
// a caller reading "a finding" where nothing was decided. The bytes ride along
// because a receipt hashes the file it read.
export const MAX_JSON_BYTES = 64 * 1024 * 1024;

function readBoundedBytes(path, code, options, label) {
  if (typeof path !== 'string' || path.length === 0) {
    refuse('bad_usage', 'a file path must be a non-empty string');
  }
  const { maxBytes = MAX_JSON_BYTES, noFollow = false } = assertOptions(options, label);
  if (!Number.isInteger(maxBytes) || maxBytes < 1) {
    refuse('bad_usage', `a file read limit is a positive whole number of bytes, got ${show(maxBytes)}`);
  }
  if (typeof noFollow !== 'boolean') refuse('bad_usage', 'a file read noFollow is true or false');
  let bytes;
  let fd;
  try {
    // O_NOFOLLOW is the atomic door on Unix, but Node does not expose it on
    // every platform. An lstat first makes the same refusal available where
    // the flag is absent; O_NOFOLLOW still closes the race where it exists.
    if (noFollow) {
      let link;
      try {
        link = lstatSync(path);
      } catch {
        // A missing or unreadable path gets the same refusal from open below.
      }
      if (link?.isSymbolicLink()) {
        refuse(code, `${path}: is a symbolic link, and this file must be a regular file`);
      }
    }
    // O_NONBLOCK keeps the open from parking on a FIFO that replaced a regular
    // file after the stat, and the fstat below judges the descriptor that is
    // actually read rather than the path that was named.
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | (noFollow ? (constants.O_NOFOLLOW ?? 0) : 0));
    const info = fstatSync(fd);
    if (!info.isFile()) {
      refuse(code, `${path}: not a regular file`);
    }
    if (info.size > maxBytes) {
      refuse(code, `${path}: ${info.size} bytes is larger than ${maxBytes}`);
    }
    const chunks = [];
    const scratch = Buffer.allocUnsafe(Math.min(maxBytes + 1, 64 * 1024));
    let total = 0;
    while (total <= maxBytes) {
      const room = Math.min(scratch.length, maxBytes + 1 - total);
      const read = readSync(fd, scratch, 0, room, null);
      if (read === 0) break;
      chunks.push(Buffer.from(scratch.subarray(0, read)));
      total += read;
    }
    if (total > maxBytes) {
      refuse(code, `${path}: ${total} bytes is larger than ${maxBytes}`);
    }
    bytes = Buffer.concat(chunks, total);
  } catch (error) {
    if (error instanceof PipeRefusal) throw error;
    const why = error?.code === 'ENOENT'
      ? 'no such file'
      : error?.code === 'EISDIR'
        ? 'is a directory'
        : error?.code === 'EACCES'
          ? 'is not readable'
          : error?.code === 'ELOOP'
            ? 'is a symbolic link, and this file must be a regular file'
            : error?.message ?? 'cannot be read';
    refuse(code, `${path}: ${why}`);
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* the read already has its answer */ }
    }
  }
  return bytes;
}

// `existsSync` follows a link, so a dangling control-file link reads as absent.
// A control file that is a link is a refusal, not a file the caller did not name.
export function pathExists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    return error?.code !== 'ENOENT';
  }
}

export function readJsonFile(path, code, options = {}) {
  const bytes = readBoundedBytes(path, code, options, 'readJsonFile');
  try {
    return { bytes, value: JSON.parse(bytes.toString('utf8')) };
  } catch (error) {
    refuse(code, `${path}: ${errorText(error)}`);
  }
}

export function readTextFile(path, code, options = {}) {
  return readBoundedBytes(path, code, options, 'readTextFile').toString('utf8');
}

// The same law on the way out: a path the caller named and this engine cannot
// write is a refusal, not an ENOENT that escapes as an engine error after the
// decision was already made and printed.
export function writeBytesFile(path, bytes, code = 'bad_usage') {
  if (typeof path !== 'string' || path.length === 0) {
    refuse('bad_usage', 'a file path must be a non-empty string');
  }
  let fd;
  try {
    // The output side holds the same rule as the read side: a path that names
    // a FIFO or a device is refused, not opened. `writeFileSync` parked on a
    // FIFO with no reader, so a receipt, a body or a trace could hang the CLI
    // after the decision was already made. O_NONBLOCK makes the open answer,
    // and fstat judges the descriptor that will be written.
    // O_NOFOLLOW keeps a write from following a symlink to somewhere the
    // caller did not name, and the truncate happens only after fstat has said
    // the descriptor is a regular file. O_TRUNC used to truncate before that
    // check, so a path that was a FIFO or a device could lose its contents and
    // only then be refused.
    fd = openSync(
      path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0),
      0o666,
    );
    const info = fstatSync(fd);
    if (!info.isFile()) refuse(code, `${path}: not a regular file`);
    ftruncateSync(fd, 0);
    const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    let offset = 0;
    while (offset < buffer.length) {
      const written = writeSync(fd, buffer, offset, buffer.length - offset);
      if (written === 0) refuse(code, `${path}: wrote nothing`);
      offset += written;
    }
  } catch (error) {
    if (error instanceof PipeRefusal) throw error;
    const why = error?.code === 'ENOENT'
      ? 'no such directory'
      : error?.code === 'EISDIR'
        ? 'is a directory'
        : error?.code === 'EACCES'
          ? 'is not writable'
          : error?.code === 'ENXIO'
            ? 'is not a regular file'
            : error?.message ?? 'cannot be written';
    refuse(code, `${path}: ${why}`);
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch { /* the write already has its answer */ }
    }
  }
}

export function writeJsonFile(path, value, code = 'bad_usage') {
  let body;
  try {
    const json = JSON.stringify(value, null, 2);
    if (json === undefined) refuse(code, `the value cannot be serialized: ${show(value)} is not JSON`);
    body = `${json}\n`;
  } catch (error) {
    if (error instanceof PipeRefusal) throw error;
    refuse(code, `the value cannot be serialized: ${errorText(error)}`);
  }
  return writeBytesFile(path, body, code);
}

// A payload is what crosses a wire - to a child process, to a transport, into a
// receipt - so "can JSON carry it" is a question every door asks, and the answer
// is one function because a second copy of a rule is how the first copy drifts.
// `JSON.stringify` throws a `TypeError` on a cycle or a `BigInt`, and a
// `TypeError` out of a boundary is a stack trace where the caller was promised a
// code. Refused as `bad_event` naming the operation, which is the code the plan
// uses for the same payload.
export function payloadJson(payload, options = {}) {
  const { id = 'a payload', where = 'the wire' } = assertOptions(options, 'payloadJson');
  try {
    const json = JSON.stringify(payload ?? null);
    // `JSON.stringify` returns undefined for a function, a symbol, or an object
    // whose toJSON returns one. That is not a serialized payload, and handing
    // undefined to a wire or a byte count turns the refusal into a TypeError or
    // a silently dropped field.
    if (json === undefined) {
      refuse('bad_event', `${typeof id === 'string' ? id : show(id)} carries a payload JSON cannot carry, so ${where} can neither carry it nor tell it from another write`);
    }
    return json;
  } catch (error) {
    if (error instanceof PipeRefusal) throw error;
    refuse('bad_event', `${typeof id === 'string' ? id : show(id)} carries a payload that cannot be serialized, so ${where} can neither carry it nor tell it from another write`);
  }
}

export function isRefusal(value) {
  return value instanceof PipeRefusal;
}
