# The WordPress gate

`pipestruct-gate.php` is an mu-plugin: a read gate on `parse_request`, built on the PHP port's `Throttle`. It exists because `docs/guides/run-wordpress.md` describes a wiring and nobody had run it. This is the wiring, run.

It ships **off**. A limiter that ships on is a limiter that takes a site down on the day it is installed.

## Wiring

```bash
ln -s "$(pwd)/ports/php/wordpress/pipestruct-gate.php" /path/to/wp-content/mu-plugins/pipestruct-gate.php
```

```php
// wp-config.php
define('PIPESTRUCT_GATE', '1');
define('PIPESTRUCT_GATE_LIMIT', 60);          // reads per window, per subject
define('PIPESTRUCT_GATE_HOOK', 'parse_request'); // or 'template_redirect'
```

The ledger is `wp-content/uploads/pipestruct-ledger.json`: schema 2, keyed by subject, written by the port's `Ledger`. Nothing is stored in an option or a transient, because a read-modify-write on either one loses hits under concurrency and a lost hit is exactly what a flood needs.

The mu-plugin `require_once`s `ports/php/src/bootstrap.php` and `ports/php/examples/throttle.php` by relative path, so a symlink into `mu-plugins/` is enough - PHP resolves `__DIR__` through the link. A plugin that ships the port inside itself copies the two files instead.

## What it does per request

| phase | what runs | what it is allowed to do |
| --- | --- | --- |
| `before` | `Throttle::before(['addr:…', 'route:…'], null)` | read the ledger, return a verdict, never dial |
| `during` | nothing | a page view has no work to coalesce; two readers are two readers |
| `after` | `Throttle::after($verdict)` | build the receipt and write it to the debug log |

The strictest subject wins, and both are spent: an address limit does not see thirty sessions behind one address, and a route limit does not see one address spreading across thirty routes. A refusal from either one stops the request.

Exempt, each with its reason in the code: admin, AJAX and cron, REST (gated per route), logged-in users, non-`GET` methods (a write is a different instrument with a different number), and `wc-ajax` cart fragments.

## Verified

WordPress 7.2, PHP 8.4.28, SQLite drop-in (`sqlite-database-integration`), `php -S`, limit 5 per 60s, one published post:

| request | status | `X-Pipestruct-Action` | `Retry-After` |
| --- | --- | --- | --- |
| 1-5 | 200 | `forward` | - |
| 6 | 429 | `drop` | 60 |
| 7 | 429 | `drop` | 60 |

The gate answered from the ledger on every request, and the sixth wrote this to `wp-content/debug.log`:

```json
{"pipe":"throttle","event":"request","key":null,"class":"serial",
 "attribution":{"consumer":"addr:127.0.0.1","capability":"throttle"},
 "verdict":"BOUNDED","action":"drop","reason":"subject over its window: addr:127.0.0.1",
 "outcome":"refused","at":1797752154305}
```

## The hook table, measured

`docs/guides/run-wordpress.md` says the earlier the hook, the less a refusal saves. The mu-plugin reports `get_num_queries()` in the refusal, so the claim is a number:

| hook | queries already run when the refusal is written |
| --- | --- |
| `parse_request` | **4** (WordPress boot: options, plugins, theme) |
| `template_redirect` | **10** (boot, the main query, and the theme's own lookups) |

Six queries per refused request, on a stock install with one post. On the day a site is being suspended for process count, that is the difference the guide is talking about.

## Re-running it

```bash
WORDPRESS_DIR=/path/to/wordpress ./ports/php/wordpress/verify.sh
```

The script starts `php -S` on a free port, empties the ledger, makes `limit + 2` requests, and fails unless the first `limit` are `200 forward` and the rest are `429 drop` with fewer queries than `template_redirect` would have spent.
