<?php
// The decision vocabulary, the receipt and the two honest non-verdicts.

namespace Pipestruct;

final class Contract
{
    const VERDICTS = array('HELD', 'SHAPED', 'LEAKED', 'BOUNDED', 'skipped', 'unreadable');
    const NON_VERDICTS = array('skipped', 'unreadable');
    const ACTIONS = array('forward', 'merge', 'defer', 'drop', 'degrade');
    const RANK = array('forward' => 0, 'degrade' => 1, 'merge' => 2, 'defer' => 3, 'drop' => 4);
    const OP_CLASSES = array('read', 'squashable', 'coalescible', 'serial');

    public static function isVerdict($value)
    {
        return in_array($value, self::VERDICTS, true);
    }

    public static function isAction($value)
    {
        return in_array($value, self::ACTIONS, true);
    }

    public static function assertDecision($decided)
    {
        if (!is_array($decided)) {
            Refusals::refuse('bad_decision', 'a decision is an object');
        }
        if (!self::isVerdict(isset($decided['verdict']) ? $decided['verdict'] : null)) {
            Refusals::refuse('unknown_verdict', self::describe(isset($decided['verdict']) ? $decided['verdict'] : null));
        }
        if (!self::isAction(isset($decided['action']) ? $decided['action'] : null)) {
            Refusals::refuse('unknown_action', self::describe(isset($decided['action']) ? $decided['action'] : null));
        }
        $reason = isset($decided['reason']) ? $decided['reason'] : null;
        if (!is_string($reason) || $reason === '') {
            Refusals::refuse('bad_decision', 'a decision needs a named reason, and a reason is a string');
        }
        $key = isset($decided['key']) ? $decided['key'] : null;
        if ($key !== null && (!is_string($key) || $key === '')) {
            Refusals::refuse('bad_decision', 'a decision key is a non-empty string or nothing, got ' . (is_string($key) ? var_export($key, true) : gettype($key)));
        }
        $extra = isset($decided['extra']) ? $decided['extra'] : null;
        $mode = is_array($extra) && array_key_exists('mergeMode', $extra) ? $extra['mergeMode'] : null;
        if ($mode !== null && !in_array($mode, array('coalesce', 'squash'), true)) {
            Refusals::refuse('bad_decision', 'a merge mode is coalesce or squash, got ' . self::describe($mode));
        }
        return $decided;
    }

    public static function decision($verdict, $action, $reason, $key = null, $extra = null)
    {
        return self::assertDecision(array(
            'verdict' => $verdict,
            'action' => $action,
            'reason' => $reason,
            'key' => $key,
            'extra' => $extra,
        ));
    }

    public static function receipt($pipe, array $event, array $decided, $outcome = null, $at = 0, $attribution = null)
    {
        return array(
            'pipe' => $pipe,
            'event' => $event['id'],
            'key' => isset($event['key']) ? $event['key'] : null,
            'class' => $event['class'],
            'attribution' => $attribution,
            'verdict' => $decided['verdict'],
            'action' => $decided['action'],
            'reason' => $decided['reason'],
            'outcome' => $outcome,
            'at' => $at,
        );
    }

    private static function describe($value)
    {
        if (is_string($value)) {
            return $value;
        }
        return (string) json_encode($value);
    }
}
