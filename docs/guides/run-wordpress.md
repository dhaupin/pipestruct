---
title: "Run it on WordPress"
description: "Where to hook, which routes to classify, why a cart must never share a counter with browsing, and what a refusal looks like to a browser."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 15
permalink: /guides/run-wordpress
layout: default
version: 0.1.0
---
# Run it on WordPress

WordPress is the host this port was built for: shared hosting, one process per request, and a suspension notice when the processes run out. This page is the shape of the wiring. The wiring itself belongs in your plugin.

## Where to hook

| hook | cost | use it for |
|---|---|---|
| `muplugins_loaded` | cheapest, before regular plugins load | the gate itself, in an mu-plugin |
| `plugins_loaded` | a little more | the gate, inside a normal plugin |
| `template_redirect` | after the main query has run | a refusal that needs the query, or an HTML page |
| `rest_pre_dispatch` | before the REST callback runs | REST routes |
| `admin-ajax.php` | per action | legacy AJAX, including WooCommerce's `wc-ajax` |

The earlier the hook, the less work the refusal saves you. A gate on `template_redirect` still pays for the query, and the query is often what gets a site suspended.

## Classify the routes before you set a number

A single limit for the whole site will break WooCommerce. The classes below are the ones that matter, and each needs its own number.

| class | example | what it costs | what a refusal does |
|---|---|---|---|
| page view | `GET /tickets/` | full boot, query, render | a 429 is survivable, a cached page is better |
| cart fragment | `?wc-ajax=get_refreshed_fragments` | fires on page load, uncached by design | never refuse a shopper mid-session; serve the previous fragment |
| store cart | `/wp-json/wc/store/v1/cart` | session read and write | never refuse; a lost cart update is a lost sale |
| checkout | `POST /?wc-ajax=checkout` | payment, stock | never refuse below a hard cap, and then say when to return |
| heartbeat | `admin-ajax.php?action=heartbeat` | logged-in only, every 15 to 120 seconds | exempt it, or the editor stops working |
| login | `wp-login.php`, `?action=lostpassword` | credential work | strict, separate, and never shared with the above |
| search | `GET /?s=` | full query | expensive and cheap to refuse |

Confirm the exact routes against your WooCommerce version. The fragments endpoint and the Store API have both moved between releases, and the class table is a starting point, not a specification.

## The one rule that matters most

Never share a counter between browsing and the cart.

`get_refreshed_fragments` fires on page load, so a shopper reading ten pages makes ten cart calls. If those share the page-view window, a normal shopper trips it and the cart stops updating. Give the cart class its own, much higher limit, and give checkout no limit short of a hard cap.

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

A `degrade` should not be a 429 at all. Serve the cached page or the previous fragment with a 200 and a header that says what happened, so the shopper never sees a failure they did not cause.

## Choosing the subject and the key

The subject is who is spending the budget. Use both, because they catch different abuse:

- `sess:` plus the WooCommerce session cookie, or the logged-in user id. This is the shopper.
- `ip:` plus `REMOTE_ADDR`, not `X-Forwarded-For` unless you control the proxy in front, because a client can send any header it likes.

A scalper running thirty devices through one connection is caught by the address window. One session refreshing from many addresses is caught by the session window. Neither alone catches both.

The key is what counts as one piece of work: method plus path plus query. The page for event 42 is not the page for event 43. Do not include the session in the key, or two shoppers on the same event stop sharing the answer.

## What to exempt

- Anything in `wp-admin` for a logged-in user with a valid nonce.
- Heartbeat, for the same reason.
- REST routes you cannot classify yet. Refusing those is how a plugin finds out at 2am.

Exempt by returning early, before the gate, and write down why in the plugin. An exemption with a reason is a decision; an exemption without one is a hole.

## Verify before you trust it

```bash
php -S 127.0.0.1:8080 bin/serve.php     # the port's own harness, no WordPress
curl -i -H 'X-Subject: read:1.2.3.4' http://127.0.0.1:8080/tickets?event=42
```

Then the same gate on a staging site with a real cart: add an item, browse ten pages, add another item, and confirm the cart still updates. If the cart breaks, the classes are wrong, not the throttle.

Watch the ledger for a day before trusting the numbers. It is a document, not a log, so it can be read while the site is up:

```bash
cat wp-content/uploads/pipestruct/ledger.json | php -r 'print_r(json_decode(stream_get_contents(STDIN), true));'
```

The ledger holds the current window, not the history. The history is the refusal log, and it is why a spike can be explained afterwards rather than argued about:

```php
$log = new Pipestruct\Examples\ReceiptLog($dir . '/refusals.jsonl');
$log->append($gate->after($verdict, $payload));
```

Only refusals are written, so a normal day adds nothing and a spike adds one line per request that was not served. Each line is the receipt: which subject tripped which window, when, and what retry hint the caller was given. That is the evidence for the host who asks what happened at 10:04, and it is the number an operator tunes the limits with.

## What belongs here and what belongs in the plugin

This repository ships the contract: the ledger, the three phases, the receipt, and the harness that proves them. The plugin ships the routes, the class table for its own traffic, the HTML for a refusal, and the subject extraction. That split is why the port has no framework assumptions: the same classes load in WordPress, Laravel, Symfony and Drupal.

## Next

`guides/run-php` for the port itself, and `reference/pipe-contract` for what a decision may say.
