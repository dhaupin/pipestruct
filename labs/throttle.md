# Throttle, in one request

`ports/php/examples/throttle.php` is the working model. This is why it has the shape it has.

## The constraint that decides everything

A shared host does not give a plugin a daemon, a queue or a long-lived process. It gives it one process per request, a cap on how many of those run at once, and a suspension notice when the cap is spent. So the throttle cannot hold anything: a request that waits is a process that is spent waiting, and held connections are how a traffic spike becomes a suspension.

Everything below follows from that one sentence.

## Two levers, and they count different things

**The window** counts requests per subject. It is the throttle: `limit` requests per `windowMs`, then refuse.

**The claim** counts work per key. It is the debounce: one request does the work for a key, and the rest get the answer it stored or are told to come back.

The window counts requests and the claim counts work, on purpose. A request served from a stored answer still cost the host a process, so it still spends a token. A throttle that only counted the expensive requests would let a spike of cheap ones suspend the site just as effectively.

## Debounce, named honestly

Real debounce is trailing edge: the work happens after the noise stops. That requires holding the request, which is the one thing this platform cannot do.

So what the example implements is leading edge. The first request for a key does the work and stores the answer for `debounceMs`; the rest are served from that answer. If a second request arrives while the first is still working and nothing is stored yet, it is refused with a retry hint rather than queued. The name `debounce` is kept because it is the same lever, but the edge is stated rather than implied: a leading-edge debounce is a stampede guard, not a quiet period.

## Refuse, degrade, and never queue

The engine's vocabulary already has the three actions this needs:

| action | what the request gets | when |
|---|---|---|
| `forward` | the work, done now | inside the window, and this request owns the key |
| `degrade` | the stored answer | inside the window, and a fresh answer exists |
| `drop` | a refusal with `Retry-After` | over the window, or the work is already in flight and there is nothing to serve |

`defer` is deliberately absent. In a batch it means "later"; in a request it means "hold the connection", which is the failure this exists to prevent.

## The ledger

A counter that lives in one process is not a counter. `ports/php/src/ledger.php` keeps it in a document with two rules the engine's own ledger already holds:

- **A ledger that cannot be read is not a fresh ledger.** Corruption refuses with `ledger_corrupt` instead of starting at zero, because the zero case is the one an attacker wants and the one a crash produces. The one exception is a file that did not exist before this call: that is a new ledger, and the difference is checked with `file_exists()` before opening, because `fopen('c+')` creates the file and would otherwise erase the distinction.
- **The write comes first.** Nothing is counted in memory that is not on disk.

Two things are different from the engine's ledger, and both are on purpose:

- **The lock is a separate file.** The document is replaced by a rename so a crash mid-write leaves the previous count. A lock on the document itself would be a lock on an inode that the rename swaps out, so a writer holding the new inode would not be stopped by a writer holding the old one.
- **The schema is version 2.** The engine's ledger is a single counter (`schemaVersion: 1`); this one is keyed by subject and claim. Each refuses the other's file rather than reinterpreting it, because a keyed document read as a single counter silently loses the detail and a single counter read as keyed refuses every subject.

`test/php.test.mjs` starts ten PHP processes against one ledger with a limit of five and asserts that exactly five are allowed. A lock that is not tested is a lock that is decoration.

## The trade-off that is not hidden

The window is fixed, not sliding. That means a burst across the boundary can spend two windows' worth in a moment: `limit` requests just before the reset and `limit` just after.

A sliding window would cost a timestamp list per subject, which is the one thing this document cannot afford to grow during a spike. For the job it does (keeping a site off a suspension list) a fixed window is enough, and the boundary burst is bounded at `2 × limit`, which is a number an operator can choose. A sliding window is the right upgrade when the quota is a billing contract rather than a survival limit.

## What this protects, and what it does not

It protects the origin: WordPress does not boot, the database is not queried, the upstream is not called. That is what gets a site suspended, so that is what this spends its effort on.

It does not stop the request from arriving. Nothing in PHP can. Absorbing a flood needs a proxy in front of the host, which needs control of DNS or a CDN. That is a different deployment, and a different part of this engine. The two are not alternatives: the gate keeps the origin alive when the proxy lets something through, and the proxy is what makes the gate's refusals cheap.

## What a plugin does with it

```php
require_once __DIR__ . '/pipestruct/src/bootstrap.php';
require_once __DIR__ . '/pipestruct/examples/throttle.php';

$gate = new Pipestruct\Examples\Throttle(
    new Pipestruct\Ledger(WP_CONTENT_DIR . '/uploads/pipestruct/ledger.json'),
    array('limit' => 30, 'windowMs' => 60000, 'debounceMs' => 2000)
);

$verdict = $gate->before($subject, $key);   // decides, never dials
$payload = $gate->during($verdict, $work);  // acts, or serves the stored answer
$receipt = $gate->after($verdict, $payload); // observes, writes nothing
```

`before` returns an action, `during` does only what that action allows, and `after` builds the receipt. A request that decides and dials in the same breath is a request nobody can audit afterwards, which is the same reason the engine separates the phases.

One host note: `flock` is reliable on local filesystems and is not guaranteed on NFS. When the lock cannot be taken the ledger refuses with `ledger_unwritable` rather than proceeding unlocked, so the failure is visible instead of being a quota that silently stops counting.
