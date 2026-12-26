### Security
- **A traveler guard reads its handle once** (`src/traveler.mjs`): `watchTraveler` checked the shape of `traveler.permissions` and then compared it again, so a stateful getter could show a broad list to the shape check and a narrow one to the revocation comparison, and a revoked grant passed unseen. The guard copies `id`, `layer`, `permissions` and `objects` before the first check.
- **Test**: `test/traveler.test.mjs` uses a permissions getter that hides `dial` on the second read.
