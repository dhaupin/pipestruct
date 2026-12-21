# pipe-header-policy

The browser boundary as a pipe. A response leaves with the baseline headers, HTML gets a CSP, and a CORS pair that cannot work is refused.

- **Applies to** `read` events that carry `payload.headers`.
- **Adds** `x-content-type-options: nosniff`, `referrer-policy: no-referrer`, `cross-origin-opener-policy: same-origin` and `cross-origin-resource-policy: same-origin` when absent.
- **Adds a CSP** to `text/html` that has none.
- **Refuses** a wildcard `Access-Control-Allow-Origin` with credentials (`unsafe_header_policy`), because a proxy that rewrites one of the pair and not the other turns a browser refusal into a hole.
- **Refuses** a header name that is not a token, a value with a control character, and one name spelled twice in different casing. Any of those would split one response into two policies.

The receipt says what was added, and a CSP that is already present is left alone and noted. A pipe does not silently tighten a caller's policy.
