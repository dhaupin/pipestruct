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

    public static function decision($verdict, $action, $reason, $key = null, $extra = null)
    {
        if (!self::isVerdict($verdict)) {
            Refusals::refuse('unknown_verdict', self::describe($verdict));
        }
        if (!self::isAction($action)) {
            Refusals::refuse('unknown_action', self::describe($action));
        }
        if (!is_string($reason) || $reason === '') {
            Refusals::refuse('bad_event', 'a decision needs a named reason');
        }
        return array(
            'verdict' => $verdict,
            'action' => $action,
            'reason' => $reason,
            'key' => $key,
            'extra' => $extra,
        );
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
