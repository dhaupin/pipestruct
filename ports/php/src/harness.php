<?php
// One pipe over a list of events.
//
// The harness owns the order of operations: plan the trace entry, apply the
// pack's decision, then settle. The trace is therefore never behind the effect.

namespace Pipestruct;

final class Harness
{
    public static function normalize($raw)
    {
        if (!is_array($raw)) {
            Refusals::refuse('bad_event', (string) json_encode($raw));
        }
        $ident = isset($raw['id']) ? $raw['id'] : null;
        if (!is_string($ident) || $ident === '') {
            Refusals::refuse('bad_event', 'event.id');
        }
        $klass = isset($raw['class']) ? $raw['class'] : null;
        if (!is_string($klass)) {
            Refusals::refuse('bad_event', $ident . ' has no class');
        }
        if (!in_array($klass, Contract::OP_CLASSES, true)) {
            Refusals::refuse('bad_event', $ident . ' has unknown class ' . $klass);
        }
        $key = array_key_exists('key', $raw) ? $raw['key'] : null;
        if ($key !== null && (!is_string($key) || $key === '')) {
            Refusals::refuse('bad_event', $ident . ' has a key that is not a non-empty string');
        }
        $seq = isset($raw['seq']) && is_int($raw['seq']) ? $raw['seq'] : 0;
        return array(
            'id' => $ident,
            'key' => $key,
            'class' => $klass,
            'op' => isset($raw['op']) ? $raw['op'] : null,
            'seq' => $seq,
            'payload' => isset($raw['payload']) ? $raw['payload'] : null,
        );
    }

    public static function runPipe(
        array $pack,
        array $events,
        array $rendering,
        $budget = null,
        $tier = 'private',
        $at = 0,
        $trace = null,
        $traveler = null,
        $mode = 'live',
        $pace = null
    ) {
        if ($budget === null) {
            $budget = Levers::createBudget(100);
        }
        $t = $trace instanceof Trace ? $trace : new Trace($pack['id'], $tier, $mode, $budget->limit);
        $packBudget = new BudgetView($budget);
        $receipts = array();
        $pending = array();
        $queue = array();
        $state = array();
        $clock = $at;

        foreach ($events as $raw) {
            $event = self::normalize($raw);
            $decided = call_user_func($pack['decide'], array(
                'event' => $event,
                'state' => $state,
                'budget' => $packBudget,
                'at' => $clock,
            ));
            // The one boundary every decider crosses, in process or in a sandbox.
            $decided = Contract::assertDecision($decided);
            // A merge is a promise about the event, not only about the decision:
            // the flush would refuse it after earlier events had already settled.
            if ($decided['action'] === 'merge') {
                $extra = isset($decided['extra']) && is_array($decided['extra']) ? $decided['extra'] : array();
                $mode = isset($extra['mergeMode']) ? $extra['mergeMode'] : 'coalesce';
                $wanted = $mode === 'squash' ? 'squashable' : 'coalescible';
                if ($event['class'] !== $wanted) {
                    Refusals::refuse('bad_decision', $event['id'] . ' is ' . $event['class']
                        . ', and a ' . $mode . ' merge needs a ' . $wanted . ' event');
                }
            }

            $t->plan(array(
                'event' => $event['id'],
                'key' => $event['key'],
                'class' => $event['class'],
                'seq' => $event['seq'],
                'action' => $decided['action'],
                'verdict' => $decided['verdict'],
                'reason' => $decided['reason'],
                'attribution' => self::attributeFor($traveler, $pack, $budget),
            ));

            $action = $decided['action'];
            if ($action === 'merge') {
                $key = self::keyOf($event);
                if (!isset($pending[$key])) {
                    $extra = isset($decided['extra']) && is_array($decided['extra']) ? $decided['extra'] : array();
                    $pending[$key] = array(
                        'mode' => isset($extra['mergeMode']) ? $extra['mergeMode'] : 'coalesce',
                        'events' => array(),
                    );
                }
                $pending[$key]['events'][] = $event;
                $receipts[] = Contract::receipt($pack['id'], $event, $decided, null, $clock, self::attributeFor($traveler, $pack, $budget));
            } elseif ($action === 'defer') {
                $extra = isset($decided['extra']) && is_array($decided['extra']) ? $decided['extra'] : array();
                $queue[] = Levers::deferEvent($event, $clock, isset($extra['maxAgeMs']) ? $extra['maxAgeMs'] : null);
                $receipts[] = Contract::receipt($pack['id'], $event, $decided, null, $clock, self::attributeFor($traveler, $pack, $budget));
            } elseif ($action === 'forward' || $action === 'degrade') {
                $outcome = self::settleForward($pack, $event, $decided, $rendering, $budget, $t, $receipts, $clock, $pace, $traveler);
                if ($outcome['deferred']) {
                    $queue[] = Levers::deferEvent($event, $clock, $outcome['maxAgeMs']);
                }
            } elseif ($action === 'drop') {
                $t->settle($event['id'], array('dropped' => true, 'reason' => $decided['reason']));
                $receipts[] = Contract::receipt($pack['id'], $event, $decided, null, $clock, self::attributeFor($traveler, $pack, $budget));
            } else {
                Refusals::refuse('unknown_action', (string) $action);
            }

            $clock += 1;
        }

        // The merge flush comes after the loop, in insertion order of the keys,
        // one settle per key. This ordering is normative.
        foreach ($pending as $key => $slot) {
            $batch = $slot['mode'] === 'squash' ? Levers::squash($slot['events']) : Levers::coalesce($slot['events']);
            $merged = $batch['merged'][0];
            $decided = Contract::decision(
                'SHAPED',
                'forward',
                ($slot['mode'] === 'squash'
                    ? 'squashed ' . count($slot['events']) . ' writes of ' . $key
                    : 'coalesced ' . count($slot['events']) . ' writes of ' . $key),
                $key
            );
            $outcome = self::settleForward($pack, $merged, $decided, $rendering, $budget, $t, $receipts, $clock, $pace, $traveler);
            if ($outcome['deferred']) {
                $queue[] = Levers::deferEvent($merged, $clock, $outcome['maxAgeMs']);
            }
            $clock += 1;
        }

        return array('receipts' => $receipts, 'trace' => $t->toArray(), 'state' => $state, 'queue' => $queue);
    }

    private static function keyOf(array $event)
    {
        return $event['key'] !== null && $event['key'] !== '' ? $event['key'] : $event['id'];
    }

    private static function attributeFor($traveler, array $pack, $budget)
    {
        return array(
            'consumer' => $traveler !== null ? $traveler['id'] : $pack['id'],
            'capability' => 'pipe:' . $pack['id'],
            'budget' => $budget->limit,
            'remaining' => $budget->remaining(),
        );
    }

    private static function settleForward($pack, array $event, array $decided, array $rendering, $budget, Trace $t, array &$receipts, $at, $pace, $traveler)
    {
        // Pacing is the outside world's limit and the budget is the frame's own,
        // so pacing is asked first: a call that never happens must not spend.
        if ($rendering['dials'] && $pace !== null && !call_user_func(array($pace, 'take'), 1)) {
            $paced = Contract::decision('BOUNDED', 'defer', 'paced, no token', $event['key'], array('maxAgeMs' => 30000));
            $t->settle($event['id'], array('deferred' => true, 'reason' => $paced['reason']));
            $receipts[] = Contract::receipt($pack['id'], $event, $paced, null, $at, self::attributeFor($traveler, $pack, $budget));
            return array('deferred' => true, 'maxAgeMs' => 30000);
        }

        if (!$budget->spend(1)) {
            $bounded = Contract::decision('BOUNDED', 'defer', 'budget exhausted, deferred', $event['key'], array('maxAgeMs' => 60000));
            $t->settle($event['id'], array('deferred' => true, 'reason' => $bounded['reason']));
            $receipts[] = Contract::receipt($pack['id'], $event, $bounded, null, $at, self::attributeFor($traveler, $pack, $budget));
            return array('deferred' => true, 'maxAgeMs' => 60000);
        }

        $outcome = call_user_func($rendering['send'], $event);
        if (!is_array($outcome)) {
            Refusals::refuse('bad_event', 'a rendering returned no outcome for ' . $event['id']);
        }
        $t->settle($event['id'], $outcome);
        $receipts[] = Contract::receipt($pack['id'], $event, $decided, $outcome['rendering'], $at, self::attributeFor($traveler, $pack, $budget));
        return array('deferred' => false);
    }
}
