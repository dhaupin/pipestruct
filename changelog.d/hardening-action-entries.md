### Security
- **An action reads the entries list once** (`src/records.mjs`): `actionOf` read `trace.entries` for the shape check and again for the loop, so a stateful getter could pass validation with a forward and hand the loop a drop. The list is read once, validated and walked from that copy.
- **Test**: `test/records.test.mjs` uses a getter that answers a valid list first and a different action second.
