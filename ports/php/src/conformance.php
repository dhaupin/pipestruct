<?php
// Run the shared case files. A case whose pack is a JavaScript module is
// reported as skipped, never as passed: a port that counted those as green
// would be claiming a test it did not run.

namespace Pipestruct;

final class Conformance
{
    public static function runCase(array $case)
    {
        $ident = isset($case['id']) ? $case['id'] : 'unnamed';
        $given = isset($case['given']) ? $case['given'] : array();
        $spec = isset($given['pack']) ? $given['pack'] : null;
        if (!is_array($spec)) {
            return array('id' => $ident, 'skipped' => 'names a pack this port cannot load: ' . json_encode($spec));
        }

        $renderingName = isset($given['rendering']) ? $given['rendering'] : 'virtual';
        $tier = isset($given['tier']) ? $given['tier'] : 'private';
        $budget = isset($given['budget']) ? $given['budget'] : 100;
        $rendering = null;

        try {
            $rendering = Renderings::resolve(
                Renderings::create(),
                $renderingName,
                $tier,
                $renderingName !== 'virtual' ? 'conformance' : null
            );
            $pack = Table::packFromTable($spec);
            Harness::runPipe($pack, $case['events'], $rendering, Levers::createBudget($budget), $tier);
        } catch (Refusal $refusal) {
            $expected = isset($case['expect']['refuses']) ? $case['expect']['refuses'] : null;
            if ($expected === null) {
                return array('id' => $ident, 'failed' => 'refused ' . $refusal->refusalCode . ', and the case expected receipts');
            }
            if ($refusal->refusalCode !== $expected) {
                return array('id' => $ident, 'failed' => 'refused ' . $refusal->refusalCode . ', the case expects ' . $expected);
            }
            return array('id' => $ident, 'passed' => true);
        }

        $expectedRefusal = isset($case['expect']['refuses']) ? $case['expect']['refuses'] : null;
        if ($expectedRefusal) {
            return array('id' => $ident, 'failed' => 'expected a refusal of ' . $expectedRefusal . ', and the run completed');
        }

        $receipts = Harness::runPipe(
            Table::packFromTable($spec),
            $case['events'],
            $rendering,
            Levers::createBudget($budget),
            $tier
        )['receipts'];
        $expected = $case['expect']['receipts'];
        if (count($receipts) !== count($expected)) {
            return array('id' => $ident, 'failed' => 'expected ' . count($expected) . ' receipts, got ' . count($receipts));
        }
        foreach ($expected as $index => $want) {
            foreach ($want as $field => $value) {
                $actual = array_key_exists($field, $receipts[$index]) ? $receipts[$index][$field] : null;
                if (!self::same($actual, $value)) {
                    return array(
                        'id' => $ident,
                        'failed' => 'receipt ' . $index . '.' . $field . ' is ' . json_encode($actual)
                            . ', the case expects ' . json_encode($value),
                    );
                }
            }
        }
        return array('id' => $ident, 'passed' => true);
    }

    public static function runAll($caseDir)
    {
        $paths = glob(rtrim($caseDir, '/') . '/*.json');
        sort($paths, SORT_STRING);
        $results = array();
        foreach ($paths as $path) {
            $results[] = self::runCase(json_decode(file_get_contents($path), true));
        }
        $passed = array();
        $skipped = array();
        $failed = array();
        foreach ($results as $item) {
            if (isset($item['passed'])) {
                $passed[] = $item;
            }
            if (isset($item['skipped'])) {
                $skipped[] = $item;
            }
            if (isset($item['failed'])) {
                $failed[] = $item;
            }
        }
        $claimed = Refusals::vocabulary();
        return array(
            'ran' => count($results),
            'passed' => count($passed),
            'skipped' => $skipped,
            'failed' => $failed,
            'vocabulary' => $claimed,
            'ok' => count($failed) === 0 && $claimed['rejects_unregistered'] && count($claimed['invented']) === 0,
        );
    }

    private static function same($actual, $expected)
    {
        if (is_array($actual) && is_array($expected)) {
            return $actual == $expected;
        }
        return $actual === $expected;
    }
}
