<?php
// A request handler for `php -S`, so the throttle can be run over real HTTP
// with real concurrency instead of being described in a README.
//
// This is the harness, not the product: it exists so `test/php-http.test.mjs`
// can start a process, fire requests at it, and check what came back. A plugin
// wires the same three calls into its own route.

require_once __DIR__ . '/../src/bootstrap.php';
require_once __DIR__ . '/../examples/throttle.php';

use Pipestruct\Examples\ReceiptLog;
use Pipestruct\Examples\Throttle;
use Pipestruct\Ledger;

$ledgerPath = getenv('PIPESTRUCT_LEDGER') ?: sys_get_temp_dir() . '/pipestruct-serve.json';
$workPath = $ledgerPath . '.work';
$logPath = $ledgerPath . '.refusals';
$limit = (int) (getenv('PIPESTRUCT_LIMIT') ?: 3);
$windowMs = (int) (getenv('PIPESTRUCT_WINDOW_MS') ?: 60000);
$debounceMs = (int) (getenv('PIPESTRUCT_DEBOUNCE_MS') ?: 5000);
$workMs = (int) (getenv('PIPESTRUCT_WORK_MS') ?: 25);

$requestUri = isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '/';
$path = parse_url($requestUri, PHP_URL_PATH);
$method = isset($_SERVER['REQUEST_METHOD']) ? $_SERVER['REQUEST_METHOD'] : 'GET';
$subject = isset($_SERVER['HTTP_X_SUBJECT']) ? $_SERVER['HTTP_X_SUBJECT'] : $_SERVER['REMOTE_ADDR'];

header('Content-Type: application/json');

if ($path === '/health') {
    echo json_encode(array('ok' => true));
    return;
}

if ($path === '/reset' && getenv('PIPESTRUCT_ALLOW_RESET') === '1') {
    foreach (array($ledgerPath, $ledgerPath . '.lock', $workPath, $logPath, $logPath . '.1') as $file) {
        @unlink($file);
    }
    echo json_encode(array('ok' => true));
    return;
}

$policy = array(
    'limit' => $limit,
    'windowMs' => $windowMs,
    'debounceMs' => $debounceMs,
    'waitMs' => (int) (getenv('PIPESTRUCT_WAIT_MS') === false ? 120 : getenv('PIPESTRUCT_WAIT_MS')),
);

try {
    $gate = new Throttle(new Ledger($ledgerPath), $policy);
    // The query is part of the key: two events are two pieces of work, and the
    // page for event 42 is not the page for event 43.
    $key = $method . ' ' . $requestUri;
    $verdict = $gate->before($subject, $key);
} catch (Pipestruct\Refusal $refusal) {
    http_response_code(500);
    echo json_encode($refusal->toArray());
    return;
}

// The work this stands in for: a database read, an upstream call, a render.
// Slow enough that concurrent requests overlap, so a broken lock would show.
$work = function () use ($workMs, $workPath) {
    usleep($workMs * 1000);
    file_put_contents($workPath, "1\n", FILE_APPEND | LOCK_EX);
    return array('tickets' => 12, 'generatedAt' => microtime(true));
};

$payload = $gate->during($verdict, $work);
$receipt = $gate->after($verdict, $payload);

// A refusal is the outcome somebody will ask about later, so it is the only one
// that costs a write.
(new ReceiptLog($logPath))->append($receipt);

header('X-Pipestruct-Action: ' . $verdict['action']);
header('X-Pipestruct-Verdict: ' . $verdict['verdict']);
header('X-Pipestruct-Outcome: ' . $receipt['outcome']);
header('X-Pipestruct-Subject: ' . $verdict['subject']);

if ($verdict['action'] === 'drop') {
    http_response_code(429);
    header('Retry-After: ' . $verdict['retryAfter']);
    echo json_encode(array(
        'outcome' => $receipt['outcome'],
        'reason' => $receipt['reason'],
        'retryAfter' => $verdict['retryAfter'],
        'receipt' => $receipt,
    ));
    return;
}

echo json_encode(array(
    'outcome' => $receipt['outcome'],
    'payload' => $payload,
    'receipt' => $receipt,
));
