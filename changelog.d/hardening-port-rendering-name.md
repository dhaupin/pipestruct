### Security

- **A rendering name that is not a string is refused in every engine** (`src/renderings.mjs`, `ports/python/pipestruct/renderings.py`, `ports/php/src/renderings.php`): the Node engine already checked the name before using it as a property key; the ports passed a list or an array straight to a map lookup and raised `TypeError` instead of `unknown_rendering`. The same case now runs against all three.
- **Tests**: `spec/conformance/cases/rendering-name-is-a-string.json` is run by the Node suite, the Python conformance run and the PHP conformance run.
