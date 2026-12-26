import assert from 'node:assert/strict';
import test from 'node:test';

import github from '../connectors/github-rest/index.js';
import { OP_CLASS } from '../src/contract.mjs';
import { runPipe } from '../src/harness.mjs';
import { createRenderings, resolveRendering } from '../src/renderings.mjs';
import { PipeRefusal } from '../src/refusals.mjs';
import { createTenants } from '../src/tenants.mjs';
import cachePack from '../packs/public/pipe-conditional-cache/index.js';

// A tenant is one credential and one line. The forge counts per credential, so
// the two failures that matter are a typo spending somebody else's token and a
// receipt that names one. Both are refusals here.
const refusal = (code) => (error) => error instanceof PipeRefusal && error.code === code;
const event = (id = 'e1') => ({ id, key: 'repo:a', class: OP_CLASS.READ, seq: 0, payload: { path: '/repos/acme/widgets' } });
const virtual = () => resolveRendering(createRenderings(), 'virtual', { tier: 'private' });

test('an id that is not in the table is refused, and no row stands in for it', () => {
  const table = createTenants({ tenants: { acme: { token: 'ghp_acme' } } });
  assert.equal(table.has('acme'), true);
  assert.equal(table.has('acme2'), false);
  assert.throws(() => table.for('acme2'), refusal('unknown_tenant'));
  assert.throws(() => table.for(''), refusal('unknown_tenant'));
  assert.throws(() => table.for(undefined), refusal('unknown_tenant'));
  assert.throws(() => table.for('ACME'), refusal('unknown_tenant'));
});

test('a tenant id or row value that is not printable is refused without a TypeError', () => {
  const table = createTenants({ tenants: { acme: { token: 'ghp_acme' } } });
  assert.throws(() => table.for(1n), refusal('unknown_tenant'));
  assert.throws(() => createTenants({ tenants: { acme: { installation: 1n } }, mint: async () => ({}) }), refusal('bad_tenant'));
  assert.throws(() => createTenants({ tenants: { acme: { token: 'ghp_x', limit: 1n } } }), refusal('bad_tenant'));
});

test('a row is a token or an installation, and a credential that cannot be sent is refused', () => {
  const bad = [
    [{ both: { token: 'ghp_x', installation: 1 } }, 'both'],
    [{ neither: {} }, 'neither'],
    [{ empty: { token: '' } }, 'an empty credential'],
    [{ notString: { token: 42 } }, 'a number'],
    [{ splits: { token: 'ghp_x\r\nx-evil: 1' } }, 'a header split'],
    [{ nul: { token: 'ghp_x\u0000' } }, 'a NUL'],
    [{ 'bad id': { token: 'ghp_x' } }, 'an id with a space is fine, the space is not a control character'],
  ];
  for (const [tenants, why] of bad) {
    if (why.startsWith('an id with a space')) {
      assert.doesNotThrow(() => createTenants({ tenants }));
      continue;
    }
    assert.throws(() => createTenants({ tenants }), refusal('bad_tenant'), why);
  }
  assert.throws(() => createTenants({ tenants: { 'a\nb': { token: 'ghp_x' } } }), refusal('bad_tenant'));
  assert.throws(() => createTenants({ tenants: { acme: { installation: 0 }, }, mint: async () => ({}) }), refusal('bad_tenant'));
  assert.throws(() => createTenants({ tenants: { acme: { installation: 7 } } }), refusal('bad_tenant'), 'an installation needs a mint');
  assert.throws(() => createTenants({ tenants: { acme: { token: 'ghp_x', limit: -1 } } }), refusal('bad_tenant'));
  assert.throws(() => createTenants({ tenants: [] }), refusal('bad_tenant'));
  assert.throws(() => createTenants({ tenants: { acme: Object.create({ token: 'ghp_x' }) } }), refusal('bad_tenant'), 'an inherited token is not a row');
  assert.throws(() => createTenants({ tenants: { acme: { token: 'ghp_x' } }, now: 'soon' }), refusal('bad_tenant'));
  const inheritedLimit = createTenants({ tenants: { acme: Object.assign(Object.create({ limit: 1 }), { token: 'ghp_x' }) }, budget: { limit: 5 } });
  assert.equal(inheritedLimit.for('acme').budget.limit, 5, 'an inherited limit is not a ceiling the row wrote');
});

test('the handle describes the credential without carrying it', async () => {
  const table = createTenants({ tenants: { acme: { token: 'ghp_secret_value' } } });
  const handle = table.for('acme');
  assert.equal(await handle.credential(), 'ghp_secret_value');
  const described = JSON.stringify({ ...handle.describe(), ...table.describe()[0] });
  assert.doesNotMatch(described, /ghp_secret_value/);
  assert.match(handle.fingerprint, /^[0-9a-f]{12}$/);
  assert.equal(handle.describe().credential, 'token');
  assert.equal(handle.expiresAt, null);
});

test('a fingerprint joins two receipts for one credential and nothing reads back out', async () => {
  const table = createTenants({ tenants: { acme: { token: 'ghp_secret_value' }, globex: { token: 'ghp_secret_value' } } });
  const [acme, globex] = [table.for('acme'), table.for('globex')];
  await acme.credential();
  await globex.credential();
  assert.equal(acme.fingerprint, globex.fingerprint);
  const other = createTenants({ tenants: { acme: { token: 'ghp_other_value' } } }).for('acme');
  await other.credential();
  assert.notEqual(acme.fingerprint, other.fingerprint);
});

test('each tenant spends from its own line, and a row may narrow the table limit', () => {
  const table = createTenants({
    tenants: { acme: { token: 'ghp_acme' }, globex: { token: 'ghp_globex', limit: 1 } },
    budget: { limit: 2 },
  });
  const acme = table.for('acme');
  const globex = table.for('globex');
  assert.equal(acme.budget.limit, 2);
  assert.equal(globex.budget.limit, 1, 'a row narrows the ceiling, it does not raise it');
  assert.equal(acme.budget.spend(1), true);
  assert.equal(acme.budget.spend(1), true);
  assert.equal(acme.budget.spend(1), false);
  assert.throws(() => acme.budget.spend(Symbol('spend')), refusal('bad_spend'));
  assert.equal(acme.budget.exhausted, true);
  assert.equal(globex.budget.spend(1), true, 'one loud tenant does not stop a quiet one');
  assert.equal(globex.budget.spend(1), false);
  assert.equal(globex.budget.remaining, 0);
});

test('a run spends the tenant line it was handed, and the receipt names that line', () => {
  const table = createTenants({ tenants: { acme: { token: 'ghp_acme', limit: 1 } }, budget: { limit: 5 } });
  const acme = table.for('acme');
  const result = runPipe({
    pack: cachePack,
    events: [event('e1'), event('e2')],
    rendering: virtual(),
    budget: acme.budget,
  });
  assert.equal(result.receipts[0].attribution.budget, 1);
  assert.equal(result.receipts[0].attribution.remaining, 0);
  assert.equal(result.receipts[1].reason, 'budget exhausted, deferred');
  assert.equal(result.receipts[1].action, 'defer');
  assert.equal(result.queue.length, 1);
});

test('an installation token is minted once for a burst and minted again when it is about to expire', async () => {
  let clock = 1_000_000;
  let mints = 0;
  const table = createTenants({
    tenants: { app: { installation: 42 } },
    now: () => clock,
    mint: async ({ tenant, installation }) => {
      mints += 1;
      assert.equal(tenant, 'app');
      assert.equal(installation, 42);
      return { token: `ghs_${mints}`, expiresAt: clock + 3_600_000 };
    },
  });
  const handle = table.for('app');
  const burst = await Promise.all([handle.credential(), handle.credential(), handle.credential()]);
  assert.deepEqual(burst, ['ghs_1', 'ghs_1', 'ghs_1']);
  assert.equal(mints, 1, 'a burst at the moment of expiry mints once');
  assert.equal(await handle.credential(), 'ghs_1');
  assert.equal(mints, 1);
  assert.equal(handle.describe().credential, 'installation');
  assert.equal(handle.describe().installation, 42);
  assert.equal(handle.expiresAt, 1_000_000 + 3_600_000);

  // Inside the skew window the token is replaced before it is dead.
  clock += 3_600_000 - 30_000;
  assert.equal(await handle.credential(), 'ghs_2');
  assert.equal(mints, 2);
});

test('a mint that fails, or returns a credential that cannot be used, is a refusal', async () => {
  const fails = createTenants({ tenants: { app: { installation: 1 } }, mint: async () => { throw new Error('app not installed'); } });
  await assert.rejects(fails.for('app').credential(), refusal('credential_unavailable'));

  const expired = createTenants({ tenants: { app: { installation: 1 } }, mint: async () => ({ token: 'ghs_x', expiresAt: 1 }) });
  await assert.rejects(expired.for('app').credential(), refusal('credential_unavailable'));

  const nothing = createTenants({ tenants: { app: { installation: 1 } }, mint: async () => null });
  await assert.rejects(nothing.for('app').credential(), refusal('credential_unavailable'));

  const splits = createTenants({ tenants: { app: { installation: 1 } }, mint: async () => ({ token: 'a\r\nb', expiresAt: Date.now() + 60_000 }) });
  await assert.rejects(splits.for('app').credential(), refusal('bad_tenant'));
});

test('the credential the table hands out is the one the connector sends, and only that one', async () => {
  const table = createTenants({ tenants: { acme: { token: 'ghp_acme' }, globex: { token: 'ghp_globex' } } });
  for (const id of table.ids()) {
    const token = await table.for(id).credential();
    const request = github.build({ event: event(), token });
    assert.equal(request.headers.authorization, `Bearer ghp_${id}`);
  }
});

test('a token the connector cannot send is refused there too, not written into a header', () => {
  for (const token of ['ghp_x\r\nx-evil: 1', 'ghp_x\u0000', '', 42, {}]) {
    assert.throws(() => github.build({ event: event(), token }), refusal('bad_tenant'), JSON.stringify(token));
  }
  const request = github.build({ event: event(), token: 'ghp_ok' });
  assert.equal(request.headers.authorization, 'Bearer ghp_ok');
  assert.equal(github.build({ event: event() }).headers.authorization, undefined);
});

test('a tenant clock is read through a bounded door, so a throwing clock is a refusal', async () => {
  let calls = 0;
  const table = createTenants({
    tenants: { acme: { installation: 7 } },
    mint: async () => ({ token: 'ghp_minted', expiresAt: 2000 }),
    now: () => {
      calls += 1;
      if (calls === 1) return 1000;
      throw new Error('clock broke');
    },
  });
  const handle = table.for('acme');
  assert.equal(await handle.credential(), 'ghp_minted');
  await assert.rejects(handle.credential(), refusal('bad_tenant'));
});

test('a tenant row or table whose fields throw is bad_tenant', () => {
  const row = new Proxy({ token: 'ghp_x' }, {
    ownKeys() { throw new Error('boom'); },
  });
  assert.throws(() => createTenants({ tenants: { acme: row } }), refusal('bad_tenant'));
  const table = new Proxy({}, { ownKeys() { throw new Error('boom'); } });
  assert.throws(() => createTenants({ tenants: table }), refusal('bad_tenant'));
});
