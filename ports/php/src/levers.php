<?php
// The pure levers. No clock, no sockets, no state of their own.

namespace Pipestruct;

final class Budget
{
    public $limit;
    public $spent;

    public function __construct($limit, $spent = 0)
    {
        $this->limit = $limit;
        $this->spent = $spent;
    }

    public function remaining()
    {
        return $this->limit - $this->spent;
    }

    public function exhausted()
    {
        return $this->spent >= $this->limit;
    }

    public function spend($count = 1)
    {
        if ($this->spent + $count > $this->limit) {
            return false;
        }
        $this->spent += $count;
        return true;
    }
}

final class Levers
{
    public static function createBudget($limit)
    {
        if (!is_int($limit) || $limit < 0) {
            Refusals::refuse('bad_event', 'budget limit must be a non-negative integer, got ' . json_encode($limit));
        }
        return new Budget($limit);
    }

    public static function coalesce(array $events)
    {
        $order = array();
        $latest = array();
        $superseded = array();
        foreach ($events as $event) {
            if ($event['class'] !== 'coalescible') {
                Refusals::refuse('bad_event', $event['id'] . ' is ' . $event['class'] . ', not coalescible');
            }
            $key = $event['key'];
            if (array_key_exists($key, $latest)) {
                $superseded[] = $latest[$key]['id'];
            } else {
                $order[] = $key;
            }
            $latest[$key] = $event;
        }
        $merged = array();
        foreach ($order as $key) {
            $merged[] = $latest[$key];
        }
        return array('merged' => $merged, 'superseded' => $superseded);
    }

    public static function squash(array $events, $ident = null)
    {
        $merged = array();
        $absorbed = array();
        foreach ($events as $event) {
            if ($event['class'] === 'serial') {
                Refusals::refuse('squash_refused', $event['id']);
            }
            if ($event['class'] !== 'squashable') {
                Refusals::refuse('bad_event', $event['id'] . ' is ' . $event['class'] . ', not squashable');
            }
            $absorbed[] = $event['id'];
        }
        if (count($events) === 0) {
            return array('merged' => $merged, 'absorbed' => $absorbed);
        }
        $last = $events[count($events) - 1];
        $key = isset($last['key']) && $last['key'] !== null ? $last['key'] : null;
        $payload = array();
        foreach ($events as $event) {
            $items = isset($event['payload']) && is_array($event['payload']) ? $event['payload'] : array();
            foreach ($items as $item) {
                $payload[] = $item;
            }
        }
        $merged[] = array(
            'id' => $ident !== null ? $ident : 'squash:' . ($key !== null ? $key : $last['id']),
            'key' => $key,
            'class' => 'squashable',
            'op' => isset($last['op']) ? $last['op'] : null,
            'payload' => $payload,
            'squashedFrom' => $absorbed,
        );
        return array('merged' => $merged, 'absorbed' => $absorbed);
    }

    public static function deferEvent(array $event, $at = 0, $maxAgeMs = null)
    {
        if (!is_int($maxAgeMs) || $maxAgeMs <= 0) {
            Refusals::refuse('no_max_age', $event['id'] . ' was deferred with maxAgeMs=' . json_encode($maxAgeMs));
        }
        $queued = $event;
        $queued['deferredAt'] = $at;
        $queued['expiresAt'] = $at + $maxAgeMs;
        return $queued;
    }
}
