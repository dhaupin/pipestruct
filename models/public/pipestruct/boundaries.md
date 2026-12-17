# Boundaries

What pipestruct will not do, and why each line is drawn where it is.

## It will not hold a key it was not given

An instance is armed explicitly and revoked explicitly. Revocation destroys the key, the state and the instance in one step, with a receipt. A pipe that cannot be revoked is a credential that cannot be rotated.

## It will not share state between instances

Two instances share no reference, and `assertIsolated` refuses if they do. Isolation is the product rather than hygiene, because the whole point of a provisioned pipe is that one consumer's budget and queue cannot be spent by another.

## It will not merge what cannot be merged

A serial operation offered to a squash is a refusal. Two comments cannot become one without lying, and a receipt that claims they did is worse than a slow pipe.

## It will not coalesce across a force push

A non-fast-forward means an intermediate commit may be pinned by an open pull request. Coalescing across it would orphan that commit, so the pack exempts it and names the exemption in the reason.

## It will not defer without a deadline

A deferral without a maximum age is a black hole. Every deferred event carries an expiry, and an event that ages out is named rather than deleted.

## It will not publish a receipt it cannot stand behind

The `staging` tier publishes, and it cannot dial. That pairing is the whole reason the tier exists: a publishable record of a decision that never spent a real call.

## It will not be a subordinate

The roster governs its members. pipestruct may sit above the family it carries, so it holds no member record. The name reservation carries the claim, and an adopters row is the answer once a consumer actually binds to the surface.
