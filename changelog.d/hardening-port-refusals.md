### Security

- **Both ports name a refusal detail without letting the name throw** (`ports/python/pipestruct/refusals.py`, `ports/php/src/refusals.php`): a Python detail with a hostile `__str__` raised out of the `Refusal` constructor, and a PHP array detail printed `Array` behind a warning. Each port has a `show` that renders JSON first, then a string, then a type name, and stores that text as the detail.
- **A Python refusal code that is not hashable is `unregistered_code`** (`ports/python/pipestruct/refusals.py`): `code in _REGISTERED` raised `TypeError` for a list, while the PHP port already checked `is_string`. Both ports agree on the refusal now.
- **Tests**: `test/port-refusals.test.mjs` drives both ports with a dict, a list and a value that cannot be printed.
