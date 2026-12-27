### Security
- **A control-file link is refused where `O_NOFOLLOW` is unavailable** (`src/refusals.mjs`): Node does not expose the flag on every platform, so `noFollow` silently followed a link there. An `lstat` precheck makes the same refusal everywhere; `O_NOFOLLOW` remains the atomic door where it exists, and the documented residual race is narrower than a rule that does nothing.
### Changed
- **A cache loader has no timer** (`docs/reference/classifiers.md`, `AGENTS.md`): a loader that never settles is a transport that never settles, and the frame does not add a clock to a cache. Timeout belongs to the transport the caller supplied.
### Fixed
- **Test**: `test/doors.test.mjs`; `spec/SPEC.md` and `docs/reference/runtime.md` record the fallback.
