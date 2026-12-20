---
title: "Run it on WordPress"
description: "Where to hook, how to classify the routes a plugin actually has, why a read flow and a write flow must never share a counter, and what a refusal looks like to a browser."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 15
permalink: /guides/run-wordpress
layout: default
version: 0.4.0
---
# Run it on WordPress

WordPress is the host this port was built for: shared hosting, one process per request, and a suspension notice when the processes run out. This page is the shape of the wiring. The wiring itself belongs in your plugin.

## Where to hook

| hook | cost | use it for |
|---|---|---|
| `muplugins_loaded` | cheapest, before regular plugins load | the gate itself, in an mu-plugin |
| `plugins_loaded` | a little more | the gate, inside a normal plugin |
| `parse_request` | before the main query runs | a read gate, which is the only hook that can refuse before the query |
| `template_redirect` | after the main query has run | a refusal that needs the query, or an HTML page |
| `rest_pre_dispatch` | before the REST callback runs | REST routes |
| `admin-ajax.php` | per action | legacy AJAX |

The earlier the hook, the less work the refusal saves you. A gate on `template_redirect` still pays for the query, and the query is often what gets a site suspended.

That is a measurement, not a metaphor: `ports/php/wordpress/pipestruct-gate.php` is a working gate on `parse_request`, and it reports `get_num_queries()` in the refusal. On a stock WordPress 7.2 with one post, a refusal on `parse_request` had already run **4** queries (boot: options, plugins, theme), and the same refusal on `template_redirect` had run **10** - the main query and the theme's own lookups, six queries per refused request. `ports/php/wordpress/README.md` has the run and `ports/php/wordpress/verify.sh` repeats it.

## Classify the routes you actually have

Do not start from a table. Start from `grep`: find every `add_action` that handles a public request, and write down what each one costs and what a refusal costs the visitor. The classes below are the shapes that turn up, not a list to assume.

| class | what it looks like | what a refusal costs |
|---|---|---|
| page view | a `GET` on a public template | a visitor who leaves |
| form post | `admin-post.php?action=...` | a submission the person cannot retry without retyping |
| endpoint read | a `template_redirect` handler that prints JSON or a file | a broken feature, silently |
| machine callback | a payment provider's IPN or webhook | money that never reconciles |
| admin traffic | anything under `wp-admin`, or a logged-in user | the operator's own work |

A read gate and a write gate are different instruments with different numbers, and they must not share a counter. A read flow is cheap to refuse and a write flow is not: a refused page view is a lost visit, a refused purchase is a lost sale, and a refused IPN is a payment that has to be reconciled by hand.

If the site runs WooCommerce, the shape of the read side changes, because the cart makes calls of its own:

| class | example | what a refusal does |
|---|---|---|
| cart fragment | `?wc-ajax=get_refreshed_fragments` | fires on page load, so a page-view window will break a normal shopper |
| store cart | `/wp-json/wc/store/v1/cart` | a lost cart update is a lost sale |
| checkout | `POST /?wc-ajax=checkout` | never refuse below a hard cap |
| heartbeat | `admin-ajax.php?action=heartbeat` | logged-in only, every 15 to 120 seconds: exempt it or the editor stops working |

Confirm the exact routes against the WooCommerce version in use. The fragments endpoint and the Store API have both moved between releases. A site without WooCommerce has none of these, and copying the table anyway sends you looking for endpoints that are not there.

## If the site already has a limiter

Many plugins arrive with one, and replacing it is usually the wrong move. Read it first, and answer three questions:

- **Is the counter atomic?** A read-modify-write on an option or a transient loses hits under concurrency, and a lost hit is exactly what a flood needs. A compare-and-swap on the stored row, or a lock, is the fix, and it may already be there.
- **Is the window sliding or fixed?** A fixed window lets a burst across the boundary spend twice the limit. A sliding window costs a timestamp list per subject and is worth it when a lost hit matters.
- **Which flows does it cover?** A limiter is usually wired to write handlers, because that is where the damage is obvious. Read paths are often not covered at all, and a read path is what a spike actually consists of.

If the counter is sound, the piece worth adding is not another counter. It is the **claim**: one request does the work for a key and the rest read the answer, which is what `Throttle::before()` and `during()` do. If the counter is sound and the reads are ungated, the piece worth adding is a read gate with its own number.

A worked example of the first case is `ports/php/wordpress/pipestruct-gate.php`: it reads the port's own `Ledger`, spends an address subject and a route subject, and serves from the ledger without dialing. A worked example of the second case is `dhaupin/khf-wp` pull request 4: a read gate on `parse_request` that reuses the plugin's own limiter on a separate `read` flow, ships off, and has a `monitor` mode so the number is measured rather than guessed. Its exemptions are the list above, and each one is written down with its reason.

## What a refusal looks like

For a JSON route:

```php
status_header(429);
header('Retry-After: ' . $retryAfter);
header('Content-Type: application/json');
echo wp_json_encode(array('error' => 'busy', 'retry_after' => $retryAfter));
exit;
```

For a page:

```php
status_header(429);
header('Retry-After: ' . $retryAfter);
nocache_headers();
wp_die(
    esc_html__('This page is busy. Try again in a moment.', 'your-plugin'),
    esc_html__('Busy', 'your-plugin'),
    array('response' => 429)
);
```

`wp_die()` without a `response` argument sends 500, which tells every crawler and monitor that the site is broken rather than busy.

A `degrade` should not be a 429 at all. Serve the cached page or the previous fragment with a 200 and a header that says what happened, so the shopper never sees a failure they did not cause. That requires a cached copy to serve, which is a page cache rather than a gate.

## Choosing the subject and the key

The subject is who is spending the budget. Use both, because they catch different abuse:

- `sess:` plus the WooCommerce session cookie, or the logged-in user id. This is the visitor.
- `ip:` plus `REMOTE_ADDR`, not `X-Forwarded-For` unless you control the proxy in front, because a client can send any header it likes.

A scraper running thirty devices through one connection is caught by the address window. One session refreshing from many addresses is caught by the session window. Neither alone catches both.

The key is what counts as one piece of work: method plus path plus query. The page for event 42 is not the page for event 43. Do not include the session in the key, or two visitors on the same event stop sharing the answer.

## What to exempt

- Anything in `wp-admin` for a logged-in user with a valid nonce.
- Heartbeat, for the same reason.
- Machine callbacks, which get a 429 and a retry hint rather than a redirect, and only above a hard cap.
- Routes you cannot classify yet. Refusing those is how a plugin finds out at 2am.

Exempt by returning early, before the gate, and write down why in the plugin. An exemption with a reason is a decision; an exemption without one is a hole.

## What a gate cannot do

Two things, and it is better to know them before an event than after:

- **It does not help when the crowd is real.** A per-subject limit only sheds a *source*. A thousand buyers arriving in one minute are a thousand subjects, each behaving normally, and the answer to that is a page cache or a proxy in front, not a throttle.
- **It does not stop the request arriving.** Nothing in PHP can. It stops the request from costing a full boot, a query and a render.

The gate keeps the origin alive when the proxy lets something through, and the proxy is what makes the gate's refusals cheap. They are not alternatives.

## Verify before you trust it

```bash
php -S 127.0.0.1:8080 bin/serve.php     # the port's own harness, no WordPress
curl -i -H 'X-Subject: read:1.2.3.4' http://127.0.0.1:8080/tickets?event=42
```

Then the same gate on a staging site: buy a ticket, browse ten pages, buy another, and confirm both purchases and the cart still work. If a flow breaks, the classes are wrong, not the throttle.

Watch the ledger for a day before trusting the numbers. It is a document, not a log, so it can be read while the site is up:

```bash
cat wp-content/uploads/pipestruct/ledger.json | php -r 'print_r(json_decode(stream_get_contents(STDIN), true));'
```

The ledger holds the current window, not the history. The history is the refusal log, and it is why a spike can be explained afterwards rather than argued about:

```php
$log = new Pipestruct\Examples\ReceiptLog($dir . '/refusals.jsonl');
$log->append($gate->after($verdict, $payload));
```

Only refusals are written, so a normal day adds nothing and a spike adds one line per request that was not served. Each line is the receipt: which subject tripped which window, when, and what retry hint the caller was given.

## What belongs here and what belongs in the plugin

This repository ships the contract: the ledger, the three phases, the receipt, and the harness that proves them. The plugin ships the routes, the class table for its own traffic, the HTML for a refusal, and the subject extraction. That split is why the port has no framework assumptions: the same classes load in WordPress, Laravel, Symfony and Drupal.

## Next

`guides/run-php` for the port itself, and `reference/pipe-contract` for what a decision may say.
