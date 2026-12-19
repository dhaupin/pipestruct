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
        // A request that arrives while the same key is being worked on waits
        // this long for the answer before being refused. It is bounded by the
        // policy and never by the upstream, so a slow origin cannot turn the
        // waiters into held connections. Set it to 0 to refuse immediately.
        'waitMs' => 120,
        'waitStepMs' => 15,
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
     *
     * More than one subject can apply, and the strictest wins. A session and an
     * address are different questions: a session limit does not see thirty
     * devices behind one address, and an address limit does not see one session
     * spread across thirty addresses. Passing both spends a token on each, so a
     * refusal from either one stops the request.
     */
    public function before($subjects, $key = null)
    {
        $subjects = is_array($subjects) ? array_values($subjects) : array($subjects);
        if (count($subjects) === 0) {
            throw new \InvalidArgumentException('a throttle needs at least one subject');
        }
        $at = $this->ledger->clock();

        foreach ($subjects as $subject) {
            $taken = $this->ledger->take($subject, $this->policy['limit'], $this->policy['windowMs']);
            if (!$taken['allowed']) {
                return $this->verdict('drop', 'BOUNDED', 'subject over its window: ' . $subject, $subject, $key,
                    null, $this->retryAfter($taken['resetAt'], $at), $at);
            }
        }
        $subject = implode(' + ', $subjects);

        if ($key !== null) {
            $cached = $this->ledger->recall($key);
            if ($cached !== null) {
                return $this->verdict('degrade', 'SHAPED', 'served a stored answer', $subject, $key, $cached,
                    null, $at);
            }
            if (!$this->ledger->claim($key, $this->policy['debounceMs'])) {
                // The work is already in flight. Wait a bounded moment for its
                // answer rather than handing a refusal to someone who would have
                // been served: a 429 on the ticket page is a buyer who leaves.
                // The wait is a few tens of milliseconds, which is cheaper than
                // doing the work twice and shorter than a WordPress boot.
                $answer = $this->waitForAnswer($key);
                if ($answer !== null) {
                    return $this->verdict('degrade', 'SHAPED', 'waited for the answer in flight', $subject, $key,
                        $answer, null, $at);
                }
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

    private function waitForAnswer($key)
    {
        $step = max(1, (int) $this->policy['waitStepMs']);
        $steps = (int) ceil($this->policy['waitMs'] / $step);
        for ($attempt = 0; $attempt < $steps; $attempt++) {
            usleep($step * 1000);
            $answer = $this->ledger->recall($key);
            if ($answer !== null) {
                return $answer;
            }
        }
        return null;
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

/**
 * The evidence, and only the evidence.
 *
 * A spike is survivable and unexplainable without a record, and a record of
 * every request is a second write per request at the exact moment the host is
 * counting writes. So this logs what did not go through: a refusal is the one
 * outcome somebody will ask about later. A normal day writes nothing, and a
 * spike writes in proportion to what went wrong rather than to what worked.
 *
 * The receipt is built by after(), which stays pure; appending is the caller's
 * decision, because a witness that writes is not a witness.
 */
final class ReceiptLog
{
    private $path;
    private $maxBytes;

    public function __construct($path, $maxBytes = 1048576)
    {
        if (!is_string($path) || $path === '') {
            throw new \InvalidArgumentException('a receipt log needs a path');
        }
        $this->path = $path;
        $this->maxBytes = $maxBytes;
    }

    public function append(array $receipt)
    {
        if (!isset($receipt['outcome']) || $receipt['outcome'] !== 'refused') {
            return false;
        }
        $this->rotate();
        $line = json_encode($receipt, JSON_UNESCAPED_SLASHES) . "\n";
        return @file_put_contents($this->path, $line, FILE_APPEND | LOCK_EX) !== false;
    }

    public function lines()
    {
        if (!is_file($this->path)) {
            return array();
        }
        $body = @file_get_contents($this->path);
        if ($body === false) {
            return array();
        }
        return array_values(array_filter(explode("\n", $body), 'strlen'));
    }

    // One file and one previous file, so the log cannot fill a quota during the
    // event it is describing.
    private function rotate()
    {
        if (!is_file($this->path)) {
            return;
        }
        clearstatcache(true, $this->path);
        if (filesize($this->path) < $this->maxBytes) {
            return;
        }
        @rename($this->path, $this->path . '.1');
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

    echo "4. a session limit and an address limit, and whichever trips first wins\n\n";
    $path3 = sys_get_temp_dir() . '/pipestruct-throttle-' . uniqid() . '.json';
    $ledger3 = new Ledger($path3, function () use (&$clock) {
        return $clock;
    });
    // One address, two sessions: the scalper case, where a session limit alone
    // would let thirty devices through one connection.
    $gate3 = new Throttle($ledger3, array('limit' => 1, 'windowMs' => 60000, 'debounceMs' => 5000));
    printf("%-4s %-24s %-9s %-8s %-18s %s\n", '#', 'subjects', 'action', 'verdict', 'outcome', 'reason');
    $trials = array(
        array('sess:aaa', 'ip:203.0.113.9'),
        array('sess:bbb', 'ip:203.0.113.9'),
    );
    foreach ($trials as $i => $subjects) {
        $verdict = $gate3->before($subjects, 'POST /cart/add');
        $payload = $gate3->during($verdict, $work);
        $receipt = $gate3->after($verdict, $payload);
        printf("%-4s %-24s %-9s %-8s %-18s %s\n", $i + 1, implode(' + ', $subjects), $verdict['action'],
            $verdict['verdict'], $receipt['outcome'], $verdict['reason']);
        $clock += 40;
    }
    echo "\n";

    echo "The ledger is a document, not a log, so it can be read while the site is up:\n\n";
    echo '   ' . trim(file_get_contents($path2)) . "\n\n";

    foreach (array($path, $path2, $path3) as $file) {
        @unlink($file);
        @unlink($file . '.lock');
    }
    return 0;
}
