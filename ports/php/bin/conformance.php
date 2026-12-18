<?php
// Run the shared case files and print the report the dialect test reads.

require_once __DIR__ . '/../src/bootstrap.php';

$dir = isset($argv[1]) ? $argv[1] : dirname(__DIR__, 3) . '/spec/conformance/cases';
$report = Pipestruct\Conformance::runAll($dir);
echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), "\n";
exit($report['ok'] ? 0 : 1);
