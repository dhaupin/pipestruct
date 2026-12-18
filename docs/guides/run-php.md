---
title: "Run it in PHP"
description: "The embedding port: require the bootstrap, arm a ledger, and gate a request in three phases. PHP 8, no autoloader, no daemon, no extensions beyond json."
author: "Creadev.org"
lang: "en"
date: 2026-12-17
last_modified_at: 2026-12-17
nav_order: 14
permalink: /guides/run-php
layout: default
version: 0.1.0
---
# Run it in PHP

`ports/php/` exists for hosts you do not control: one process per request, no daemon, no queue, no autoloader. It needs PHP 8 and the `json` extension, which every shared host already has.

## Install

Copy `ports/php/` into your project and require the bootstrap. There is no autoloader on purpose, because a plugin should not have to teach itself a class map.

```php
require_once __DIR__ . '/pipestruct/src/bootstrap.php';
require_once __DIR__ . '/pipestruct/examples/throttle.php';
```

## Gate a request in three phases

```php
use Pipestruct\Examples\Throttle;
use Pipestruct\Ledger;

$gate = new Throttle(
    new Ledger(__DIR__ . '/var/pipestruct-ledger.json'),
    array('limit' => 30, 'windowMs' => 60000, 'debounceMs' => 2000)
);

$verdict = $gate->before(array('sess:' . $session, 'ip:' . $address), 'GET /tickets?event=42');
$payload = $gate->during($verdict, function () {
    return fetch_tickets(42);          // your expensive work
});
$receipt = $gate->after($verdict, $payload);
```

`before` decides and never dials. `during` does only what the verdict allows. `after` builds the receipt and writes nothing. A request that decides and dials in the same breath is a request nobody can audit afterwards.

The receipt is the observation, and persisting it is the caller's decision, which is what keeps the last phase a witness:

```php
(new Pipestruct\Examples\ReceiptLog(__DIR__ . '/var/refusals.jsonl'))->append($receipt);
```

`ReceiptLog` writes only refusals. A served request is not evidence of anything, and a log of every request is a second write per request at the moment the host is counting writes.

## The policy

| key | meaning |
|---|---|
| `limit` | requests allowed per subject per window |
| `windowMs` | the length of that window |
| `debounceMs` | how long one key's answer is reused, and how long its claim is held |
| `waitMs` | how long a request waits for an answer already in flight, bounded by policy |
| `retryAfter` | what the caller is told on a drop |

The window counts requests, not work. A request served from a stored answer still cost the host a process, so it still spends a token. A throttle that counted only the expensive requests would let a spike of cheap ones suspend the site just as effectively.

## More than one subject

A session limit and an address limit answer different questions. A session limit does not see thirty devices behind one address; an address limit does not see one session spread across thirty addresses. Pass both and the strictest wins:

```php
$verdict = $gate->before(array('sess:' . $session, 'ip:' . $address), $key);
```

Each subject spends its own token, so a refusal from either one stops the request, and the reason names which one tripped.

## Route classes

A ledger keys by subject, so a class is a prefix. One document, several policies, and no window collides with another:

```php
$pages = new Throttle($ledger, array('limit' => 60, 'windowMs' => 60000));
$cart  = new Throttle($ledger, array('limit' => 240, 'windowMs' => 60000));

$verdict = $pages->before('read:' . $subject, $key);
$verdict = $cart->before('cart:' . $subject, $key);
```

That is how a shopper's cart stops being throttled by their browsing. `guides/run-wordpress` has the classes a WooCommerce site needs.

## What comes back

| action | status | body | headers |
|---|---|---|---|
| `forward` | 200 | your payload | `X-Pipestruct-Outcome: forwarded` |
| `degrade` | 200 | the stored answer | `X-Pipestruct-Outcome: served-from-cache` |
| `drop` | 429 | a reason and a receipt | `Retry-After: <seconds>` |

`defer` is deliberately absent. In a batch it means later; in a request it means holding the connection, which is the failure this exists to prevent.

## When the ledger fails

| refusal | what it means | what to do |
|---|---|---|
| `ledger_corrupt` | the document is not the document we wrote | alert, do not reset: a reset during a spike is the worst moment to lose the count |
| `ledger_unwritable` | the lock or the write failed | alert; the request is refused rather than counted in memory only |

A file that did not exist before the call is a fresh ledger. A file that existed and is empty is not, and the difference is checked before opening, because `fopen('c+')` creates the file.

## Verify it locally

```bash
php bin/conformance.php      # the shared case files
php bin/selftest.php         # the ledger, the window, the throttle
php examples/throttle.php    # the working model, printed
php -S 127.0.0.1:8080 bin/serve.php   # real HTTP, real concurrency
```

`test/php-http.test.mjs` starts that server with `PHP_CLI_SERVER_WORKERS=4`, fires five simultaneous requests for one key, and asserts the work ran once. A lock that is not tested is a lock that is decoration.

## What is not ported yet

The mash, the hooks, the worker boundary, the fabric and the services. `ports/php/dialect.json` says so, and the dialect test fails if the claim and the files disagree.

## Next

`guides/run-wordpress` for the plugin shape, and `reference/pipe-contract` for what a decision may say.
