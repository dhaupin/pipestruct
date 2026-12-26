### Security
- **A loaded pack carries a frozen manifest** (`src/packs.mjs`): the loader returned the parsed manifest by reference, so a caller could rewrite the file's claims through the pack handle after validation. It is copied and frozen now.
- **Test**: `test/hooks.test.mjs` attempts to rename the manifest of a loaded pack.
