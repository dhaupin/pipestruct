<?php
// A pack whose logic is data, so a case file can name a pack a port can run.
//
// Matching is equality on primitives and nothing else: a richer predicate would
// be a language, and a language is what a port gets wrong.

namespace Pipestruct;

final class Table
{
    public static function packFromTable($spec)
    {
        if (!is_array($spec)) {
            Refusals::refuse('bad_manifest', 'a table pack is an object carrying an id, rules and a fallback');
        }
        $ident = isset($spec['id']) ? $spec['id'] : null;
        if (!is_string($ident) || $ident === '') {
            Refusals::refuse('bad_manifest', 'a table pack needs an id');
        }
        $rules = isset($spec['rules']) ? $spec['rules'] : null;
        if (!is_array($rules)) {
            Refusals::refuse('bad_manifest', $ident . ': rules must be an array');
        }
        $fallback = isset($spec['fallback']) ? $spec['fallback'] : null;
        if (!is_array($fallback)) {
            Refusals::refuse('bad_manifest', $ident . ': a table must carry a fallback for the events no rule matches');
        }
        self::assertAnswer($ident . ': fallback', $fallback);

        foreach (array_values($rules) as $index => $rule) {
            if (!is_array($rule)) {
                Refusals::refuse('bad_manifest', $ident . ': rule ' . $index . ' is not an object');
            }
            if (!array_key_exists('when', $rule)) {
                Refusals::refuse('bad_manifest', $ident . ': rule ' . $index . ' has no when');
            }
            self::assertWhen($ident . ': rule ' . $index . ' when', $rule['when']);
            $hasThen = array_key_exists('then', $rule);
            $hasRefuse = array_key_exists('refuse', $rule);
            if ($hasThen === $hasRefuse) {
                Refusals::refuse('bad_manifest', $ident . ': rule ' . $index . ' must carry exactly one of then or refuse');
            }
            if ($hasRefuse && (!is_string($rule['refuse']) || $rule['refuse'] === '')) {
                Refusals::refuse('bad_manifest', $ident . ': rule ' . $index . ' refuse must be a code');
            }
            if ($hasThen) {
                self::assertAnswer($ident . ': rule ' . $index . ' then', $rule['then']);
            }
        }

        $decide = function ($context) use ($rules, $fallback, $ident) {
            if (!is_array($context) || !isset($context['event']) || !is_array($context['event'])) {
                Refusals::refuse('bad_event', $ident . ': a table decides an event object');
            }
            $event = $context['event'];
            foreach ($rules as $rule) {
                if (!self::matches($rule['when'], $event)) {
                    continue;
                }
                if (array_key_exists('refuse', $rule)) {
                    $reason = isset($rule['reason']) ? $rule['reason'] : 'refused by a table rule';
                    Refusals::refuse($rule['refuse'], $event['id'] . ': ' . $reason);
                }
                $then = $rule['then'];
                return Contract::decision(
                    $then['verdict'],
                    $then['action'],
                    $then['reason'],
                    isset($then['key']) ? $then['key'] : null,
                    isset($then['extra']) ? $then['extra'] : null
                );
            }
            return Contract::decision(
                $fallback['verdict'],
                $fallback['action'],
                $fallback['reason'],
                isset($fallback['key']) ? $fallback['key'] : null,
                isset($fallback['extra']) ? $fallback['extra'] : null
            );
        };

        return array(
            'id' => $ident,
            'title' => isset($spec['title']) ? $spec['title'] : null,
            'properties' => isset($spec['properties']) ? $spec['properties'] : array(),
            'appliesTo' => function ($event) {
                return true;
            },
            'decide' => $decide,
        );
    }

    private static function assertAnswer($label, $answer)
    {
        foreach (array('verdict', 'action', 'reason') as $field) {
            $value = is_array($answer) && isset($answer[$field]) ? $answer[$field] : null;
            if (!is_string($value) || $value === '') {
                Refusals::refuse('bad_manifest', $label . '.' . $field . ' must be a non-empty string');
            }
        }
        $key = is_array($answer) && array_key_exists('key', $answer) ? $answer['key'] : null;
        if ($key !== null && (!is_string($key) || $key === '')) {
            Refusals::refuse('bad_manifest', $label . '.key must be a non-empty string or null');
        }
        $extra = is_array($answer) && array_key_exists('extra', $answer) ? $answer['extra'] : null;
        if ($extra !== null) {
            if (!is_array($extra)) {
                Refusals::refuse('bad_manifest', $label . '.extra must be an object or null');
            }
            if (array_key_exists('mergeMode', $extra)
                && !in_array($extra['mergeMode'], array('coalesce', 'squash'), true)) {
                Refusals::refuse('bad_manifest', $label . '.extra.mergeMode is coalesce or squash, got ' . json_encode($extra['mergeMode']));
            }
        }
    }

    // A when is a map of field to primitive, and it names at least one field.
    // JSON decodes both {} and [] to an empty PHP array, so the empty check is
    // what keeps either spelling from matching every event and shadowing the
    // fallback the loader requires.
    private static function assertWhen($label, $when)
    {
        if (!is_array($when)) {
            Refusals::refuse('bad_manifest', $label . ' must be an object of field to primitive');
        }
        if (count($when) === 0) {
            Refusals::refuse('bad_manifest', $label . ' names no field, so it would match every event and the fallback would be dead');
        }
        foreach ($when as $field => $value) {
            if (!is_scalar($value) && $value !== null) {
                Refusals::refuse('bad_manifest', 'rule for ' . $field . ' matches on ' . gettype($value) . ', and a table matches on equality only');
            }
        }
    }

    private static function matches(array $when, array $event)
    {
        foreach ($when as $field => $value) {
            if (!is_scalar($value) && $value !== null) {
                Refusals::refuse('bad_manifest', 'rule for ' . $field . ' matches on ' . gettype($value) . ', and a table matches on equality only');
            }
            $actual = isset($event[$field]) ? $event[$field] : null;
            if (!self::equals($actual, $value)) {
                return false;
            }
        }
        return true;
    }

    // Equality on primitives, with the one wrinkle JSON brings: a number may
    // arrive as an int or a float, and both are the same number.
    private static function equals($actual, $expected)
    {
        if ($expected === null) {
            return $actual === null;
        }
        if (is_bool($expected)) {
            return $actual === $expected;
        }
        if (is_int($expected) || is_float($expected)) {
            return (is_int($actual) || is_float($actual)) && $actual == $expected;
        }
        return is_string($actual) && $actual === $expected;
    }
}
