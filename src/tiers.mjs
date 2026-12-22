import { assertOptions, refuse, show } from './refusals.mjs';

export const TIER = Object.freeze({
  PUBLIC: 'public',
  PRIVATE: 'private',
  LOCAL: 'local',
  STAGING: 'staging',
});

export const TIERS = Object.freeze(Object.values(TIER));

// Disclosure rank. `staging` sits at public's rank because its receipts are
// publishable by construction, but it cannot dial, which is checked apart.
const RANK = Object.freeze({ local: 0, private: 1, staging: 2, public: 2 });

export function assertTier(tier) {
  if (!TIERS.includes(tier)) refuse('unknown_tier', show(tier));
  return tier;
}

// A tier never widens silently. `local` to `private` to `public` is a
// reviewed act, the same way a mount moves between tiers.
export function widen(from, to, options = {}) {
  const { granted = false } = assertOptions(options, 'widen');
  assertTier(from);
  assertTier(to);
  if (RANK[to] > RANK[from] && !granted) {
    refuse('tier_widened', `${from} to ${to} needs a grant`);
  }
  return to;
}

// `staging` is the tier where the transparency promise and the safety
// invariant are the same fact: publishable receipts, and nothing that dials.
// A local write is fine there; a call out to a forge is not.
export function assertRendering(tier, renderingName, options = {}) {
  const { dials = false } = assertOptions(options, 'assertRendering');
  assertTier(tier);
  if (tier === TIER.STAGING && dials) {
    const name = typeof renderingName === 'string' ? renderingName : show(renderingName);
    refuse('staging_dials', `${tier} cannot use ${name}`);
  }
}

export function publishes(tier) {
  return RANK[assertTier(tier)] >= 2;
}
