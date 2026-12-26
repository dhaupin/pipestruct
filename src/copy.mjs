// A nested value is copied before it is frozen, because the caller still owns
// the object it handed in. A cycle would make a naive walk recurse forever, so
// the copy remembers what it has already seen. A value that is not a record or
// an array is cloned with the platform's structured clone rather than walked as
// an empty object: a Date, a Map, a Set and a Buffer are values, not records,
// and turning one into `{}` loses the body a receipt is supposed to name.
import { refuse } from './refusals.mjs';

const isRecord = (value) => {
  try {
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  } catch {
    return false;
  }
};

export function copyFrozen(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  let array;
  try {
    array = Array.isArray(value);
  } catch {
    refuse('bad_event', 'a value could not be copied');
  }
  if (!array && !isRecord(value)) {
    if (typeof structuredClone === 'function') {
      try {
        const cloned = structuredClone(value);
        // A typed array view cannot be frozen with elements, and freezing the
        // caller's value would reach outside the copy. The clone is the value.
        try {
          return Object.freeze(cloned);
        } catch {
          return cloned;
        }
      } catch {
        refuse('bad_event', 'a value could not be copied');
      }
    }
    refuse('bad_event', 'a value could not be copied');
  }
  const copy = array ? [] : {};
  seen.set(value, copy);
  let keys;
  try {
    keys = Object.keys(value);
  } catch {
    refuse('bad_event', 'a value could not be copied');
  }
  for (const key of keys) {
    let field;
    try {
      field = value[key];
    } catch {
      refuse('bad_event', 'a value could not be copied');
    }
    Object.defineProperty(copy, key, {
      value: copyFrozen(field, seen),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return Object.freeze(copy);
}
