import { ACTION, VERDICT, decision } from '../../../src/contract.mjs';
import { refuse } from '../../../src/refusals.mjs';

// Named shapes only. A generic entropy heuristic is tempting and wrong here:
// this pack refuses, so a false positive blocks a legitimate call, and the
// cost of that is paid by whoever cannot ship. The shapes below are ones a
// provider issues and a provider can revoke, which is what makes a refusal
// actionable.
const PATTERNS = Object.freeze([
  ['github_token', /gh[pousr]_[A-Za-z0-9]{36}/],
  ['github_pat', /github_pat_[A-Za-z0-9_]{22,}/],
  ['openai_key', /sk-[A-Za-z0-9_-]{20,}/],
  ['aws_access_key', /AKIA[0-9A-Z]{16}/],
  ['slack_token', /xox[baprs]-[A-Za-z0-9-]{10,}/],
  ['private_key', /-----BEGIN [A-Z ]{0,20}PRIVATE KEY-----/],
  ['jwt', /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/],
]);

const MAX_DEPTH = 6;
const MAX_NODES = 5000;

// A payload that cannot be scanned is not a payload that passed. Both bounds
// below are refusals rather than skips, because the alternative is a control
// that reports clean on anything shaped to avoid it.
function scan(value, at, found, budget, depth) {
  if (depth > MAX_DEPTH) refuse('unscannable_payload', `payload nests deeper than ${MAX_DEPTH} at ${at}`);
  budget.nodes -= 1;
  if (budget.nodes < 0) refuse('unscannable_payload', `payload exceeds ${MAX_NODES} nodes`);

  if (typeof value === 'string') {
    for (const [name, pattern] of PATTERNS) {
      if (pattern.test(value)) found.push({ pattern: name, at });
    }
    return;
  }
  if (Buffer.isBuffer(value)) {
    scan(value.toString('utf8'), at, found, budget, depth);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => scan(item, `${at}[${index}]`, found, budget, depth + 1));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) scan(item, `${at}.${key}`, found, budget, depth + 1);
  }
}

export default {
  id: 'pipe-secret-scan',
  title: 'credential shape refusal',
  properties: [1, 3],

  appliesTo() {
    return true;
  },

  decide({ event }) {
    const found = [];
    scan(event.payload, 'payload', found, { nodes: MAX_NODES }, 0);

    if (found.length > 0) {
      // The value never appears in the message. Only where it was and what it
      // looked like, which is enough to fix and not enough to leak.
      const where = found.map((hit) => `${hit.pattern} at ${hit.at}`).join(', ');
      refuse('secret_in_payload', `${event.id}: ${where}`);
    }

    return decision({
      verdict: VERDICT.HELD,
      action: ACTION.FORWARD,
      reason: 'no credential shape in the payload',
      key: event.key,
    });
  },
};
