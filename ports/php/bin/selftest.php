<?php
// The port's own checks, for the parts the shared case files cannot reach: the
// ledger, its window, its refusal modes, and the throttle built on it.
//
// No framework, because a plugin's host will not have one either.

require_once __DIR__ . '/../src/bootstrap.php';
require_once __DIR__ . '/../examples/throttle.php';

use Pipestruct\Examples\ReceiptLog;
use Pipestruct\Examples\Throttle;
use Pipestruct\Ledger;
use Pipestruct\Refusal;
use Pipestruct\Table;

$checks = 0;
$failures = array();

function check($label, $condition, $detail = '')
{
    global $checks, $failures;
    $checks++;
    if (!$condition) {
        $failures[] = $label . ($detail === '' ? '' : ' (' . $detail . ')');
    }
}

function expectRefusal($label, $code, $work)
{
    try {
        $work();
        check($label, false, 'nothing was refused');
    } catch (Refusal $refusal) {
        check($label, $refusal->refusalCode === $code, 'refused ' . $refusal->refusalCode . ', expected ' . $code);
    }
}

function scratch($suffix = '.json')
{
    return sys_get_temp_dir() . '/pipestruct-selftest-' . uniqid() . $suffix;
}

function cleanup($path)
{
    @unlink($path);
    @unlink($path . '.lock');
    foreach (glob($path . '.*.tmp') as $temp) {
        @unlink($temp);
    }
}

// 1. A window allows its limit and then refuses.
$path = scratch();
$clock = 1000;
$ledger = new Ledger($path, function () use (&$clock) {
    return $clock;
});
$allowed = 0;
for ($i = 0; $i < 5; $i++) {
    $taken = $ledger->take('a', 3, 1000);
    if ($taken['allowed']) {
        $allowed++;
    }
}
check('a window allows exactly its limit', $allowed === 3, 'allowed ' . $allowed . ' of 5');
$taken = $ledger->take('a', 3, 1000);
check('a refused take still reports the window', $taken['spent'] === 3 && $taken['resetAt'] === 2000);

// 2. The count survives a new process, which is the whole point of the file.
$reopened = new Ledger($path, function () use (&$clock) {
    return $clock;
});
$taken = $reopened->take('a', 3, 1000);
check('the count survives a new reader', $taken['allowed'] === false && $taken['spent'] === 3);

// 3. The window rolls over.
$clock = 2000;
$taken = $reopened->take('a', 3, 1000);
check('the window rolls over', $taken['allowed'] === true && $taken['spent'] === 1);

// 4. A subject is not another subject.
$taken = $reopened->take('b', 3, 1000);
check('subjects do not share a window', $taken['allowed'] === true && $taken['spent'] === 1);
cleanup($path);

// 5. A missing file is a fresh ledger; an empty one is not.
$path = scratch();
$fresh = new Ledger($path);
$taken = $fresh->take('a', 2, 1000);
check('a missing file is a fresh ledger', $taken['allowed'] === true);
cleanup($path);

$path = scratch();
file_put_contents($path, '');
expectRefusal('an empty file is corrupt', 'ledger_corrupt', function () use ($path) {
    $ledger = new Ledger($path);
    $ledger->take('a', 2, 1000);
});
cleanup($path);

// 6. Garbage is corrupt, and a single-counter ledger is not silently reused.
$path = scratch();
file_put_contents($path, 'not json at all');
expectRefusal('garbage is corrupt', 'ledger_corrupt', function () use ($path) {
    $ledger = new Ledger($path);
    $ledger->take('a', 2, 1000);
});
cleanup($path);

$path = scratch();
file_put_contents($path, json_encode(array('schemaVersion' => 1, 'spent' => 5)));
expectRefusal('a single-counter ledger is refused, not reinterpreted', 'ledger_corrupt', function () use ($path) {
    $ledger = new Ledger($path);
    $ledger->take('a', 2, 1000);
});
cleanup($path);

// 7. Claims: one owner, a stored answer, and a release that frees the key.
$path = scratch();
$clock = 1000;
$ledger = new Ledger($path, function () use (&$clock) {
    return $clock;
});
check('the first caller claims the key', $ledger->claim('k', 500) === true);
check('the second caller does not', $ledger->claim('k', 500) === false);
check('a claim alone stores no answer', $ledger->recall('k') === null);
$ledger->remember('k', array('tickets' => 12), 500);
check('a stored answer is recalled', $ledger->recall('k') === array('tickets' => 12));
$clock = 1600;
check('a stale answer is not recalled', $ledger->recall('k') === null);
check('the key is free after its window', $ledger->claim('k', 500) === true);
$ledger->release('k');
check('a release frees the key', $ledger->claim('k', 500) === true);
cleanup($path);

// 8. The throttle: a spike of identical requests does the work once.
$path = scratch();
$clock = 1000;
$ledger = new Ledger($path, function () use (&$clock) {
    return $clock;
});
$gate = new Throttle($ledger, array('limit' => 10, 'windowMs' => 60000, 'debounceMs' => 5000));
$ran = 0;
$work = function () use (&$ran) {
    $ran++;
    return array('tickets' => 12);
};
$actions = array();
for ($i = 0; $i < 4; $i++) {
    $verdict = $gate->before('visitor-' . $i, 'GET /tickets?event=42');
    $gate->during($verdict, $work);
    $gate->after($verdict);
    $actions[] = $verdict['action'];
    $clock += 10;
}
check('four identical requests run the work once', $ran === 1, 'ran ' . $ran . ' times');
check('the first forwards and the rest are served',
    $actions === array('forward', 'degrade', 'degrade', 'degrade'), implode(',', $actions));
cleanup($path);

// 9. The throttle: a subject over its window is dropped with a retry hint.
$path = scratch();
$clock = 1000;
$ledger = new Ledger($path, function () use (&$clock) {
    return $clock;
});
$gate = new Throttle($ledger, array('limit' => 3, 'windowMs' => 60000, 'debounceMs' => 5000));
$drops = 0;
$hinted = 0;
$seen = array();
for ($i = 0; $i < 6; $i++) {
    $verdict = $gate->before('visitor-1', 'GET /tickets?event=' . $i);
    $gate->during($verdict, function () {
        return array('tickets' => 12);
    });
    $seen[] = $verdict['action'];
    if ($verdict['action'] === 'drop') {
        $drops++;
        if (is_int($verdict['retryAfter']) && $verdict['retryAfter'] > 0) {
            $hinted++;
        }
    }
    $clock += 10;
}
check('six requests against a limit of three drop three', $drops === 3, 'dropped ' . $drops);
check('every drop carries a retry hint', $hinted === 3, 'hinted ' . $hinted);
check('the throttle never defers', !in_array('defer', $seen, true), implode(',', $seen));
cleanup($path);

// 10. after() only observes: it writes nothing and changes nothing.
$path = scratch();
$clock = 1000;
$ledger = new Ledger($path, function () use (&$clock) {
    return $clock;
});
$gate = new Throttle($ledger, array('limit' => 10));
$verdict = $gate->before('visitor-1', 'GET /tickets?event=42');
$gate->during($verdict, function () {
    return array('tickets' => 12);
});
$before = file_get_contents($path);
$receipt = $gate->after($verdict, array('tickets' => 12));
$second = $gate->after($verdict, array('tickets' => 12));
check('after writes nothing', file_get_contents($path) === $before);
check('after reports the verdict it was given', $receipt['action'] === $verdict['action']);
check('after is idempotent', $receipt === $second);
check('the receipt carries the ten fields', count($receipt) === 10, 'got ' . count($receipt));
cleanup($path);

// 10b. A claim held elsewhere ends in a drop once the bounded wait is spent.
$path = scratch();
$clock = 1000;
$ledger = new Ledger($path, function () use (&$clock) {
    return $clock;
});
$gate = new Throttle($ledger, array('limit' => 10, 'debounceMs' => 5000, 'waitMs' => 40, 'waitStepMs' => 10));
$ledger->claim('GET /tickets', 5000);
$verdict = $gate->before('visitor-2', 'GET /tickets');
check('a claim held elsewhere ends in a drop', $verdict['action'] === 'drop', $verdict['action']);
check('the drop says when to come back', is_int($verdict['retryAfter']) && $verdict['retryAfter'] > 0);
cleanup($path);

// 10c. Two subjects, and whichever trips first stops the request.
$path = scratch();
$clock = 1000;
$ledger = new Ledger($path, function () use (&$clock) {
    return $clock;
});
$gate = new Throttle($ledger, array('limit' => 1, 'windowMs' => 60000, 'debounceMs' => 5000));
$first = $gate->before(array('sess:aaa', 'ip:203.0.113.9'), 'POST /cart/add');
$second = $gate->before(array('sess:bbb', 'ip:203.0.113.9'), 'POST /cart/add');
check('a second session on the same address is refused', $first['action'] === 'forward' && $second['action'] === 'drop',
    $first['action'] . ',' . $second['action']);
check('the refusal names the subject that tripped', strpos($second['reason'], 'ip:203.0.113.9') !== false,
    $second['reason']);
cleanup($path);

// 10d. The receipt log keeps the refusals and only the refusals.
$path = scratch();
$logPath = $path . '.refusals';
$clock = 1000;
$ledger = new Ledger($path, function () use (&$clock) {
    return $clock;
});
$gate = new Throttle($ledger, array('limit' => 1, 'windowMs' => 60000, 'debounceMs' => 5000));
$log = new ReceiptLog($logPath);
$forwarded = $gate->before('visitor-1', 'GET /a');
$log->append($gate->after($forwarded, array('tickets' => 12)));
check('a forwarded request writes no line', count($log->lines()) === 0, count($log->lines()) . ' lines');
$refused = $gate->before('visitor-1', 'GET /b');
$log->append($gate->after($refused, null));
check('a refusal writes one line', count($log->lines()) === 1);
$entry = json_decode($log->lines()[0], true);
check('the line is the receipt', $entry['outcome'] === 'refused' && $entry['action'] === 'drop', json_encode($entry));
check('the line carries no payload', !isset($entry['payload']));
@unlink($logPath);
cleanup($path);

// 11. A failed attempt gives its claim back, or one error refuses the site.
$path = scratch();
$clock = 1000;
$ledger = new Ledger($path, function () use (&$clock) {
    return $clock;
});
$gate = new Throttle($ledger, array('limit' => 10, 'debounceMs' => 5000));
$verdict = $gate->before('visitor-1', 'GET /tickets?event=42');
try {
    $gate->during($verdict, function () {
        throw new RuntimeException('upstream said no');
    });
} catch (RuntimeException $error) {
    // expected
}
$next = $gate->before('visitor-2', 'GET /tickets?event=42');
check('a failed attempt frees the key for the next request', $next['action'] === 'forward', $next['action']);
cleanup($path);

// 12. A table decides an event, and a table that is not an object is refused.
$table = Table::packFromTable(array(
    'id' => 'table-demo',
    'rules' => array(),
    'fallback' => array('verdict' => 'HELD', 'action' => 'forward', 'reason' => 'no rule'),
));
expectRefusal('a table decision with no event is bad_event', 'bad_event', function () use ($table) {
    $table['decide'](array());
});
expectRefusal('a table spec that is not an array is bad_manifest', 'bad_manifest', function () {
    Table::packFromTable(null);
});

if (count($failures) > 0) {
    echo "SELFTEST: FAIL\n";
    foreach ($failures as $failure) {
        echo '  ' . $failure . "\n";
    }
    exit(1);
}

echo 'SELFTEST: PASS (' . $checks . " checks)\n";
exit(0);
