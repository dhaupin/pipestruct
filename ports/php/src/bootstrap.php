<?php
// The port has no autoloader on purpose: a WordPress plugin that requires these
// files should not have to teach itself a class map, and require_once is the one
// loading mechanism every shared host already understands.

require_once __DIR__ . '/refusals.php';
require_once __DIR__ . '/contract.php';
require_once __DIR__ . '/trace.php';
require_once __DIR__ . '/levers.php';
require_once __DIR__ . '/ledger.php';
require_once __DIR__ . '/table.php';
require_once __DIR__ . '/renderings.php';
require_once __DIR__ . '/harness.php';
require_once __DIR__ . '/conformance.php';
