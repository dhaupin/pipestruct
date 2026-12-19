import { readFileSync } from 'node:fs';

const spec = JSON.parse(
  readFileSync(new URL('../spec/refusals.json', import.meta.url), 'utf8'),
);

export const PREFIX = spec.prefix;
export const CODES = Object.freeze(Object.keys(spec.codes));
const REGISTERED = new Set(CODES);

export class PipeRefusal extends Error {
  constructor(code, detail) {
    const registered = REGISTERED.has(code);
    const finalCode = registered ? code : 'unregistered_code';
    super(
      registered
        ? `${PREFIX}${code}${detail ? `: ${detail}` : ''}`
        : `${PREFIX}unregistered_code: ${code}${detail ? `: ${detail}` : ''}`,
    );
    this.name = 'PipeRefusal';
    this.code = finalCode;
    this.registered = registered;
    this.detail = detail ?? null;
  }

  toJSON() {
    return { ok: false, code: `${PREFIX}${this.code}`, detail: this.detail };
  }
}

export function refuse(code, detail) {
  throw new PipeRefusal(code, detail);
}

export function isRefusal(value) {
  return value instanceof PipeRefusal;
}
