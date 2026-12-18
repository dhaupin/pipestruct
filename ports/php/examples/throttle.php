<?php
// A request-scoped throttle in the shape a plugin can use.
//
// Three phases, and each one is allowed to do exactly one thing:
//
//   before  decides. It reads the ledger and returns a verdict. It never dials.
//   during  acts. It either does the work, or serves the stored answer, or does
//           nothing because the verdict said so.
//   after   observes. It builds the receipt and writes nothing back.
//
// That split is the engine's (see src/stages.mjs), applied to one request
// instead of a batch: a request that decides and dials in the same breath is a
// request nobody can audit after the fact.
//
// Why a class and not a pack: a pack is a decision over an event, and this
// decision needs a counter that outlives the event. The pack-shaped version of
// this is a table pack plus a ledger budget, which is what the engine's own
// `run` does. This is the same policy written for the shape shared hosting
// actually has: one process, one request, no daemon.

namespace Pipestruct\Examples;

require_once __DIR__ . '/../src/bootstrap.php';

use Pipestruct\Ledger;

final class Throttle
{
    const POLICY = array(
        'limit' => 30,
        'windowMs' => 60000,
        'debounceMs' => 2000,
        'retryAfter' => 30,
    );

    private $ledger;
    private $policy;

    public function __construct(Ledger $ledger, array $policy = array())
    {
        $this->ledger = $ledger;
        $this->policy = array_merge(self::POLICY, $policy);
    }

    public function policy()
    {
        return $this->policy;
    }

    /**
     * Decide what this request is allowed to do. Never dials.
     *
     * The window counts requests, and the claim counts work. A request served
     * from a stored answer still cost the host a process, so it still spends a
     * token: a throttle that only counted the expensive ones would let a spike
     * of cheap ones suspend the site just as effectively.
     */
    public function before($subject, $key = null)
    {
        $at = $this->ledger->clock();
        $taken = $this->ledger->take($subject, $this->policy['limit'], $this->policy['windowMs']);

        if (!$taken['allowed']) {
            return $this->verdict('drop', 'BOUNDED', 'subject over its window', $subject, $key, null,
                $this->retryAfter($taken['resetAt'], $at), $at);
        }

        if ($key !== null) {
            $cached = $this->ledger->recall($key);
            if ($cached !== null) {
                return $this->verdict('degrade', 'SHAPED', 'served a stored answer', $subject, $key, $cached,
                    null, $at);
            }
            if (!$this->ledger->claim($key, $this->policy['debounceMs'])) {
                // The work is already in flight and there is nothing stored yet,
                // so there is no answer to serve. Say when to come back rather
                // than holding the connection: a shared host counts entry
                // processes, and a held request is a process spent waiting.
                return $this->verdict('drop', 'BOUNDED', 'the same request is already in flight', $subject, $key,
                    null, max(1, (int) ceil($this->policy['debounceMs'] / 1000)), $at);
            }
        }

        return $this->verdict('forward', 'HELD', 'within the window', $subject, $key, null, null, $at);
    }

    /** Do the thing the verdict allows, and nothing else. */
    public function during(array $verdict, $work)
    {
        if ($verdict['action'] === 'degrade') {
            return $verdict['payload'];
        }
        if ($verdict['action'] !== 'forward') {
            return null;
        }

        try {
            $payload = call_user_func($work);
        } catch (\Throwable $error) {
            // A failed attempt gives its claim back, or one broken request would
            // poison the key for the whole debounce window and turn a single
            // error into a site-wide refusal.
            if ($verdict['key'] !== null) {
                $this->ledger->release($verdict['key']);
            }
            throw $error;
        }

        if ($verdict['key'] !== null) {
            $this->ledger->remember($verdict['key'], $payload, $this->policy['debounceMs']);
        }
        return $payload;
    }

    /** Build the receipt. This is the only thing the last phase may do. */
    public function after(array $verdict, $payload = null)
    {
        return array(
            'pipe' => 'throttle',
            'event' => $verdict['key'] !== null ? $verdict['key'] : 'request',
            'key' => $verdict['key'],
            'class' => 'serial',
            'attribution' => array('consumer' => $verdict['subject'], 'capability' => 'throttle'),
            'verdict' => $verdict['verdict'],
            'action' => $verdict['action'],
            'reason' => $verdict['reason'],
            'outcome' => $verdict['action'] === 'forward' ? 'forwarded'
                : ($verdict['action'] === 'degrade' ? 'served-from-cache' : 'refused'),
            'at' => $verdict['at'],
        );
    }

    private function verdict($action, $verdict, $reason, $subject, $key, $payload, $retryAfter, $at)
    {
        return array(
            'action' => $action,
            'verdict' => $verdict,
            'reason' => $reason,
            'subject' => $subject,
            'key' => $key,
            'payload' => $payload,
            'retryAfter' => $retryAfter,
            'at' => $at,
        );
    }

    private function retryAfter($resetAt, $at)
    {
        return max(1, (int) ceil(($resetAt - $at) / 1000));
    }
}

// The demo runs only when this file is the entry point, so a plugin can require
// it for the class without executing anything.
if (PHP_SAPI === 'cli' && isset($argv[0]) && realpath($argv[0]) === realpath(__FILE__)) {
    exit(demo());
}

function demo()
{
    // tempnam() would create the file, and an empty file that already existed is
    // a ledger someone emptied, which this refuses. A path that does not exist
    // yet is the fresh case.
    $path = sys_get_temp_dir() . '/pipestruct-throttle-' . uniqid() . '.json';
    $clock = 1700000000000;

    // A fixed clock, because a demo that sleeps is a demo that fails on a busy
    // machine and teaches nothing when it does.
    $ledger = new Ledger($path, function () use (&$clock) {
        return $clock;
    });

    $ran = 0;
    $work = function () use (&$ran) {
        $ran++;
        return array('tickets' => 12);
    };

    echo "1. debounce: four requests for one key, one window\n\n";
    $gate = new Throttle($ledger, array('limit' => 10, 'windowMs' => 60000, 'debounceMs' => 5000));
    printf("%-4s %-12s %-9s %-8s %-18s %s\n", '#', 'subject', 'action', 'verdict', 'outcome', 'reason');
    for ($i = 1; $i <= 4; $i++) {
        $verdict = $gate->before('visitor-' . $i, 'GET /tickets?event=42');
        $payload = $gate->during($verdict, $work);
        $receipt = $gate->after($verdict, $payload);
        printf("%-4s %-12s %-9s %-8s %-18s %s\n", $i, $verdict['subject'], $verdict['action'],
            $verdict['verdict'], $receipt['outcome'], $verdict['reason']);
        $clock += 40;
    }
    printf("\n   the work ran %d time(s) for %d requests\n\n", $ran, 4);

    echo "2. throttle: six distinct keys from one subject, a limit of three\n\n";
    $ran = 0;
    $path2 = sys_get_temp_dir() . '/pipestruct-throttle-' . uniqid() . '.json';
    $ledger2 = new Ledger($path2, function () use (&$clock) {
        return $clock;
    });
    $gate2 = new Throttle($ledger2, array('limit' => 3, 'windowMs' => 60000, 'debounceMs' => 5000));
    printf("%-4s %-12s %-9s %-8s %-18s %s\n", '#', 'subject', 'action', 'verdict', 'outcome', 'reason');
    for ($i = 1; $i <= 6; $i++) {
        $verdict = $gate2->before('visitor-1', 'GET /tickets?event=' . $i);
        $payload = $gate2->during($verdict, $work);
        $receipt = $gate2->after($verdict, $payload);
        printf("%-4s %-12s %-9s %-8s %-18s %s%s\n", $i, $verdict['subject'], $verdict['action'],
            $verdict['verdict'], $receipt['outcome'], $verdict['reason'],
            $verdict['retryAfter'] === null ? '' : ' (retry after ' . $verdict['retryAfter'] . 's)');
        $clock += 40;
    }
    printf("\n   the work ran %d time(s) for %d requests\n\n", $ran, 6);

    echo "3. the window rolls over, and the same subject is allowed again\n\n";
    $clock += 60001;
    $verdict = $gate2->before('visitor-1', 'GET /tickets?event=7');
    $payload = $gate2->during($verdict, $work);
    $receipt = $gate2->after($verdict, $payload);
    printf("   %-12s %-9s %-8s %-18s %s\n\n", $verdict['subject'], $verdict['action'],
        $verdict['verdict'], $receipt['outcome'], $verdict['reason']);

    echo "The ledger is a document, not a log, so it can be read while the site is up:\n\n";
    echo '   ' . trim(file_get_contents($path2)) . "\n\n";

    foreach (array($path, $path2) as $file) {
        @unlink($file);
        @unlink($file . '.lock');
    }
    return 0;
}
