### Security

- **A registry load is whole or nothing** (`src/fabric.mjs`): `load` applied objects, groups and schemas as it walked, so a document with a good group before a refused one left the good group in the fabric after the refusal. A caller that caught the error held authority the document did not validate. The maps are snapshotted and restored on failure.
- **Tests**: `test/fabric.test.mjs` loads a document whose second group is refused and asserts both the object and the first group were rolled back.
