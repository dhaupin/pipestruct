<?php
// A pack whose logic is data, so a case file can name a pack a port can run.
//
// Matching is equality on primitives and nothing else: a richer predicate would
// be a language, and a language is what a port gets wrong.

namespace Pipestruct;

final class Table
{
    const FALLBACK = array('verdict' => 'HELD', 'action' => 'forward', 'reason' => 'no rule matched');

    public static function packFromTable(array $spec)
    {
        $ident = isset($spec['id']) ? $spec['id'] : null;
        if (!is_string($ident) || $ident === '') {
            Refusals::refuse('bad_manifest', 'a table pack needs an id');
        }
        $rules = isset($spec['rules']) ? $spec['rules'] : null;
        if (!is_array($rules)) {
            Refusals::refuse('bad_manifest', $ident . ': rules must be an array');
        }

        foreach (array_values($rules) as $index => $rule) {
            if (!is_array($rule)) {
                Refusals::refuse('bad_manifest', $ident . ': rule ' . $index . ' is not an object');
            }
            if (!isset($rule['when']) || !is_array($rule['when'])) {
                Refusals::refuse('bad_manifest', $ident . ': rule ' . $index . ' has no when');
            }
            $hasThen = array_key_exists('then', $rule);
            $hasRefuse = array_key_exists('refuse', $rule);
            if ($hasThen === $hasRefuse) {
                Refusals::refuse('bad_manifest', $ident . ': rule ' . $index . ' must carry exactly one of then or refuse');
            }
            if ($hasRefuse && !is_string($rule['refuse'])) {
                Refusals::refuse('bad_manifest', $ident . ': rule ' . $index . ' refuse must be a code');
            }
            if ($hasThen) {
                foreach (array('verdict', 'action', 'reason') as $field) {
                    $value = is_array($rule['then']) && isset($rule['then'][$field]) ? $rule['then'][$field] : null;
                    if (!is_string($value) || $value === '') {
                        Refusals::refuse('bad_manifest', $ident . ': rule ' . $index . ' then.' . $field . ' must be a non-empty string');
                    }
                }
            }
        }

        $decide = function (array $context) use ($rules) {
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
            return Contract::decision(self::FALLBACK['verdict'], self::FALLBACK['action'], self::FALLBACK['reason']);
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
