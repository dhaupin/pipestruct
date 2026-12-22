### Security

- **A payload JSON cannot carry is refused, not returned as `undefined`** (`src/refusals.mjs`): `payloadJson` returned whatever `JSON.stringify` returned, and that is `undefined` for a function, a `Symbol`, or an object whose `toJSON` returns nothing. The worker wire dropped the field silently and the virtual rendering passed `undefined` to `Buffer.byteLength`, which threw a `TypeError` after the run had planned the write. Both are `bad_event` naming the event now, and `test/doors.test.mjs` holds the three shapes.
