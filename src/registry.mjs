import { createBudget } from './levers.mjs';
import { assertOptions, refuse } from './refusals.mjs';
import { assertTier } from './tiers.mjs';

// A provisioned pipe instance is the unit of the product: its own budget,
// queue, state, keys and trace. Isolation is the product, not hygiene, so
// every instance owns its own references and shares nothing.
export function createRegistry() {
  const instances = new Map();

  const registry = {
    provision(options = {}) {
      const { id, tier = 'staging', budget = 100 } = assertOptions(options, 'registry.provision');
      if (typeof id !== 'string' || id.length === 0) refuse('bad_usage', 'instance id');
      if (instances.has(id)) refuse('bad_usage', `instance ${id} already exists`);
      let armedKey = null;
      const instance = Object.freeze({
        id,
        tier: assertTier(tier),
        budget: createBudget(budget),
        state: new Map(),
        queue: [],
        traces: [],
        // The key is mutable while the instance exists, but the identity and
        // the budget are not. Freezing the record stopped a caller replacing
        // the tier after provisioning; the accessor keeps arm and revoke working.
        get armedKey() {
          return armedKey;
        },
        set armedKey(value) {
          armedKey = value;
        },
      });
      instances.set(id, instance);
      return { ok: true, verb: 'provision', id, tier: instance.tier, budget: instance.budget.limit };
    },

    has(id) {
      return instances.has(id);
    },

    get(id) {
      const instance = instances.get(id);
      if (!instance) refuse('revoked', id);
      return instance;
    },

    list() {
      return [...instances.values()].map((i) => ({
        id: i.id,
        tier: i.tier,
        budget: i.budget.limit,
        spent: i.budget.spent,
      }));
    },

    arm(id, key) {
      if (typeof key !== 'string' || key.length === 0) refuse('bad_usage', 'arm needs a key');
      registry.get(id).armedKey = key;
      return { ok: true, verb: 'arm', id };
    },

    // Revocation is a first class verb: destroying the instance revokes its
    // key and its state in one step, with a receipt. A pipe that cannot be
    // revoked is a credential that cannot be rotated.
    revoke(id) {
      const instance = registry.get(id);
      const receipts = instance.traces.length;
      instance.armedKey = null;
      instance.state.clear();
      instance.queue.length = 0;
      instances.delete(id);
      return { ok: true, verb: 'revoke', id, tier: instance.tier, receipts };
    },

    assertIsolated(a, b) {
      const x = registry.get(a);
      const y = registry.get(b);
      if (
        x === y ||
        x.state === y.state ||
        x.budget === y.budget ||
        x.queue === y.queue ||
        x.traces === y.traces
      ) {
        refuse('isolation_breach', `${a} and ${b} share a reference`);
      }
      return true;
    },
  };

  return Object.freeze(registry);
}
