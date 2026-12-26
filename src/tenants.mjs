import { createHash } from 'node:crypto';

import { SUBJECT, createSubjectBudgets } from './budget.mjs';
import { assertOptions, refuse, show, errorText } from './refusals.mjs';

// A tenant is one credential and one line. The forge counts per credential, so a
// gate that keeps one token for every installation spends one customer's quota
// on another customer's traffic, and the first anyone hears of it is a 403 on an
// account that did nothing.
//
// Two things this table refuses to do, because they are the two mistakes that
// matter. It never falls back to a default credential when a tenant id is not in
// the table: a typo must not spend somebody else's token, so an unknown id is
// `unknown_tenant` and the caller has to fix the id. And it never puts the
// credential where a receipt can reach it: a handle carries the id and a
// fingerprint, and the token comes out of one method, because a receipt that
// names the token is a receipt that is a secret.
const UNSENDABLE = /[\u0000-\u001f\u007f]/;
// A token that is about to die is minted again now, not when the request it was
// minted for comes back a 401.
const REMAINING_MS = 60_000;

function checkToken(token, where) {
  if (typeof token !== 'string' || token.length === 0) {
    refuse('bad_tenant', `${where}: a credential is a non-empty string`);
  }
  if (UNSENDABLE.test(token)) {
    refuse('bad_tenant', `${where}: a credential carrying a control character cannot be sent as a header`);
  }
  return token;
}

// Stable across runs, and one way. Two receipts that name the same credential
// can be joined; nothing can be read back out of it.
export const fingerprintOf = (token) => createHash('sha256').update(token).digest('hex').slice(0, 12);

function checkRow(id, rawRow, mint) {
  if (typeof id !== 'string' || id.length === 0 || UNSENDABLE.test(id)) {
    refuse('bad_tenant', `a tenant id is a non-empty string without control characters, got ${show(id)}`);
  }
  if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
    refuse('bad_tenant', `${id}: a tenant is a map`);
  }
  // A tenant row is extension data, so its fields are copied once before any
  // check reads them. A getter that throws is a bad tenant, not a stack.
  let row;
  try {
    row = { ...rawRow };
  } catch (error) {
    refuse('bad_tenant', `${id}: a tenant could not be read: ${errorText(error)}`);
  }
  const own = (key) => Object.prototype.hasOwnProperty.call(row, key);
  const hasToken = own('token') && row.token !== undefined && row.token !== null;
  const hasInstallation = own('installation') && row.installation !== undefined && row.installation !== null;
  if (hasToken === hasInstallation) {
    refuse('bad_tenant', `${id}: a tenant is a token or an installation, not both and not neither`);
  }
  const limit = own('limit') ? row.limit ?? null : null;
  if (limit !== null && (!Number.isInteger(limit) || limit < 0)) {
    refuse('bad_tenant', `${id}: a tenant limit must be a non-negative integer, got ${show(limit)}`);
  }
  if (hasToken) return { id, token: checkToken(row.token, id), limit };
  if (!Number.isInteger(row.installation) || row.installation < 1) {
    refuse('bad_tenant', `${id}: an installation is a positive whole number, got ${show(row.installation)}`);
  }
  if (typeof mint !== 'function') {
    refuse('bad_tenant', `${id}: an installation tenant needs a mint function, and none was passed`);
  }
  return { id, installation: row.installation, limit };
}

/**
 * A table of tenants, each with its own credential and its own budget line.
 *
 * @param {{
 *   tenants?: Record<string, {token?: string, installation?: number, limit?: number}>,
 *   mint?: ((request: {tenant: string, installation: number}) => Promise<{token: string, expiresAt: number}>) | null,
 *   budget?: {limit: number, windowMs?: number, maxSubjects?: number},
 *   now?: () => number,
 * }} options
 */
export function createTenants(options = {}) {
  const { tenants = {}, mint = null, budget = { limit: 100 }, now = () => Date.now() } = assertOptions(options, 'createTenants');
  if (typeof now !== 'function') refuse('bad_tenant', 'a tenant table clock is a function');
  if (!tenants || typeof tenants !== 'object' || Array.isArray(tenants)) {
    refuse('bad_tenant', 'the tenant table is an object keyed by tenant id');
  }
  // A clock is extension input, so every read is bounded. A throw or a
  // non-finite answer became a raw rejection out of `credential` on the fast
  // path, after a credential had already been minted.
  const clockNow = () => {
    let value;
    try {
      value = now();
    } catch (error) {
      refuse('bad_tenant', `a tenant table clock could not be read: ${errorText(error)}`);
    }
    if (!Number.isFinite(value)) {
      refuse('bad_tenant', `a tenant table clock is a finite number, got ${show(value)}`);
    }
    return value;
  };
  const rows = new Map();
  let entries;
  try {
    entries = Object.entries(tenants);
  } catch (error) {
    refuse('bad_tenant', `the tenant table could not be read: ${errorText(error)}`);
  }
  for (const [id, row] of entries) {
    rows.set(id, checkRow(id, row, mint));
  }
  const budgets = createSubjectBudgets(budget);
  const handles = new Map();

  const line = (row) => {
    const subject = { kind: SUBJECT.ACCOUNT, value: row.id };
    // A row may narrow the table's limit, never widen it: the table is the
    // operator's ceiling and a tenant row is one customer's allowance under it.
    const ceiling = row.limit === null ? budgets.limit : Math.min(row.limit, budgets.limit);
    const spent = () => budgets.peek(subject).spent;
    return Object.freeze({
      get limit() {
        return ceiling;
      },
      get spent() {
        return spent();
      },
      get remaining() {
        return Math.max(0, ceiling - spent());
      },
      get exhausted() {
        return spent() >= ceiling;
      },
      spend(n = 1) {
        if (!Number.isInteger(n) || n < 1) refuse('bad_spend', `a spend is a positive whole number of calls, got ${show(n)}`);
        if (spent() + n > ceiling) return false;
        return budgets.spend(subject, n);
      },
    });
  };

  const handleFor = (row) => {
    const cached = handles.get(row.id);
    if (cached) return cached;

    let current = row.token ? { token: row.token, expiresAt: null } : null;
    let inFlight = null;
    const handle = {
      id: row.id,
      installation: row.installation ?? null,
      budget: line(row),
      get fingerprint() {
        return current ? fingerprintOf(current.token) : null;
      },
      get expiresAt() {
        return current?.expiresAt ?? null;
      },
      // The one door the credential comes out of. A mint is shared by every
      // caller that asks while it is running, so a burst of requests at the
      // moment a token expires mints once rather than once per request.
      async credential() {
        if (current && (current.expiresAt === null || current.expiresAt - clockNow() > REMAINING_MS)) {
          return current.token;
        }
        if (inFlight) return inFlight;
        inFlight = (async () => {
          try {
            const minted = await mint({ tenant: row.id, installation: row.installation });
            if (!minted || typeof minted !== 'object') {
              refuse('credential_unavailable', `${row.id}: mint returned no credential`);
            }
            const token = checkToken(minted.token, row.id);
            if (!Number.isFinite(minted.expiresAt) || minted.expiresAt <= clockNow()) {
              refuse('credential_unavailable', `${row.id}: mint returned a credential that is already expired`);
            }
            current = { token, expiresAt: minted.expiresAt };
            return token;
          } catch (error) {
            if (error?.code) throw error;
            refuse('credential_unavailable', `${row.id}: mint failed: ${errorText(error)}`);
          } finally {
            inFlight = null;
          }
        })();
        return inFlight;
      },
      // What may go in a receipt or a log line. The token is not in it.
      describe() {
        return Object.freeze({
          id: row.id,
          credential: row.token ? 'token' : 'installation',
          installation: row.installation ?? null,
          fingerprint: current ? fingerprintOf(current.token) : null,
          expiresAt: current?.expiresAt ?? null,
          limit: handle.budget.limit,
          remaining: handle.budget.remaining,
        });
      },
    };
    const frozen = Object.freeze(handle);
    handles.set(row.id, frozen);
    return frozen;
  };

  return Object.freeze({
    ids() {
      return [...rows.keys()];
    },
    // The only lookup there is. There is no default row and no first row, so an
    // id that is not in the table cannot spend a credential that is.
    for(id) {
      const row = rows.get(id);
      if (!row) {
        refuse('unknown_tenant', `${show(id)} is not in the tenant table (${[...rows.keys()].join(', ') || 'empty'})`);
      }
      return handleFor(row);
    },
    has(id) {
      return rows.has(id);
    },
    describe() {
      return [...rows.values()].map((row) => handleFor(row).describe());
    },
  });
}
