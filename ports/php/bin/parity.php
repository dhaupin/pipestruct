<?php
// Run one table pack over one event file and print the receipts, so a test can
// compare them with this engine's receipts field for field.

require_once __DIR__ . '/../src/bootstrap.php';

$args = array();
for ($i = 1; $i < $argc; $i++) {
    if (substr($argv[$i], 0, 2) === '--' && isset($argv[$i + 1])) {
        $args[substr($argv[$i], 2)] = $argv[++$i];
    }
}
foreach (array('pack', 'events') as $needed) {
    if (!isset($args[$needed])) {
        fwrite(STDERR, "usage: parity.php --pack <rules.json> --events <events.json> [--budget 100]\n");
        exit(2);
    }
}

try {
    $spec = json_decode(file_get_contents($args['pack']), true);
    $events = json_decode(file_get_contents($args['events']), true);
    if (!is_array($spec)) {
        throw new Pipestruct\Refusal('bad_manifest', $args['pack'] . ' is not a pack');
    }
    if (!is_array($events)) {
        throw new Pipestruct\Refusal('bad_event', $args['events'] . ' is not an array of events');
    }
    $budget = isset($args['budget']) ? (int) $args['budget'] : 100;
    $pack = Pipestruct\Table::packFromTable($spec);
    $result = Pipestruct\Harness::runPipe(
        $pack,
        $events,
        Pipestruct\Renderings::resolve(Pipestruct\Renderings::create(), 'virtual'),
        Pipestruct\Levers::createBudget($budget)
    );
    echo json_encode(array('receipts' => $result['receipts']), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), "\n";
} catch (Pipestruct\Refusal $refusal) {
    fwrite(STDERR, json_encode($refusal->toArray()) . "\n");
    exit(2);
}
