<?php
// A budget that survives between requests, and the single-flight state a
// request-scoped throttle needs.
//
// The engine's in-memory budget is the right lever for one run. This is what a
// caller arms when a quota has to mean something across processes, because a
// budget that resets on restart is a budget that can be refunded by crashing.
//
// The document is versioned separately from the engine's single-counter ledger
// (schemaVersion 1). A keyed, windowed document read as a single counter would
// silently lose the per-subject detail, and a single counter read as this would
// refuse every subject, so the two refuse each other's files instead of guessing.

namespace Pipestruct;

final class Ledger
{
    const SCHEMA = 2;

    private $path;
    private $now;

    public function __construct($path, $now = null)
    {
        if (!is_string($path) || $path === '') {
            Refusals::refuse('bad_event', 'a ledger needs a path');
        }
        $this->path = $path;
        $this->now = $now;
    }

    public function path()
    {
        return $this->path;
    }

    public function clock()
    {
        if ($this->now === null) {
            return (int) round(microtime(true) * 1000);
        }
        return (int) call_user_func($this->now);
    }

    /**
     * Take from a subject's window, atomically.
     *
     * The limit and the window are passed in rather than stored, because a
     * ledger that remembers policy is a ledger that has an opinion. The caller
     * owns the number; this owns the count.
     *
     * @return array{allowed:bool,spent:int,limit:int,resetAt:int}
     */
    public function take($subject, $limit, $windowMs, $amount = 1)
    {
        if (!is_string($subject) || $subject === '') {
            Refusals::refuse('bad_event', 'a window needs a subject');
        }
        if (!is_int($limit) || $limit < 0) {
            Refusals::refuse('bad_event', 'window limit must be a non-negative integer, got ' . json_encode($limit));
        }
        if (!is_int($windowMs) || $windowMs <= 0) {
            Refusals::refuse('bad_event', 'window length must be a positive integer, got ' . json_encode($windowMs));
        }
        if (!is_int($amount) || $amount <= 0) {
            Refusals::refuse('bad_event', 'a take must be a positive integer, got ' . json_encode($amount));
        }

        return $this->mutate(function (array &$doc) use ($subject, $limit, $windowMs, $amount) {
            $now = $this->clock();
            $slot = isset($doc['counters'][$subject]) ? $doc['counters'][$subject] : null;
            if ($slot === null || $now - $slot['windowStart'] >= $windowMs) {
                $slot = array('spent' => 0, 'windowStart' => $now, 'expiresAt' => $now + $windowMs);
            }
            $allowed = $slot['spent'] + $amount <= $limit;
            if ($allowed) {
                $slot['spent'] += $amount;
            }
            $doc['counters'][$subject] = $slot;
            return array(
                'allowed' => $allowed,
                'spent' => $slot['spent'],
                'limit' => $limit,
                'resetAt' => $slot['expiresAt'],
            );
        });
    }

    /**
     * Claim the right to do a key's work, once per window.
     *
     * This is the stampede guard: on a spike, five hundred requests for the same
     * uncached page arrive together, and one of them does the work. The others
     * either read the stored answer or are told to come back.
     */
    public function claim($key, $ttlMs)
    {
        $this->requireKey($key, $ttlMs);
        return $this->mutate(function (array &$doc) use ($key, $ttlMs) {
            $now = $this->clock();
            if (isset($doc['claims'][$key]) && $doc['claims'][$key]['until'] > $now) {
                return false;
            }
            $doc['claims'][$key] = array('until' => $now + $ttlMs, 'payload' => null, 'storedAt' => null);
            return true;
        });
    }

    /** Store the answer for a claimed key, so the next request can be served. */
    public function remember($key, $payload, $ttlMs)
    {
        $this->requireKey($key, $ttlMs);
        $this->mutate(function (array &$doc) use ($key, $payload, $ttlMs) {
            $now = $this->clock();
            $doc['claims'][$key] = array('until' => $now + $ttlMs, 'payload' => $payload, 'storedAt' => $now);
            return null;
        });
    }

    /** The stored answer for a key, or null when there is none that is still fresh. */
    public function recall($key)
    {
        $this->requireKey($key, 1);
        return $this->mutate(function (array &$doc) use ($key) {
            if (!isset($doc['claims'][$key])) {
                return null;
            }
            $claim = $doc['claims'][$key];
            if ($claim['until'] <= $this->clock() || $claim['payload'] === null) {
                return null;
            }
            return $claim['payload'];
        });
    }

    /** Give a key back, so a failed attempt does not poison it for its window. */
    public function release($key)
    {
        $this->requireKey($key, 1);
        $this->mutate(function (array &$doc) use ($key) {
            unset($doc['claims'][$key]);
            return null;
        });
    }

    private function requireKey($key, $ttlMs)
    {
        if (!is_string($key) || $key === '') {
            Refusals::refuse('bad_event', 'a claim needs a key');
        }
        if (!is_int($ttlMs) || $ttlMs <= 0) {
            Refusals::refuse('bad_event', 'a claim needs a positive window, got ' . json_encode($ttlMs));
        }
    }

    /**
     * Read, change and write under one lock.
     *
     * The lock lives on its own file so the document can be replaced by a
     * rename. A lock on the document itself would be a lock on an inode that a
     * rename swaps out, and a writer holding the new inode would not be stopped
     * by a writer holding the old one. Renaming the document is what makes a
     * crash mid-write leave the previous count rather than a half-written file,
     * which is the same reason the engine's ledger writes then renames.
     */
    private function mutate($change)
    {
        $lock = @fopen($this->path . '.lock', 'c');
        if ($lock === false) {
            Refusals::refuse('ledger_unwritable', $this->path . ': cannot open the lock');
        }
        if (!flock($lock, LOCK_EX)) {
            fclose($lock);
            Refusals::refuse('ledger_unwritable', $this->path . ': cannot lock');
        }

        try {
            $existed = file_exists($this->path);
            $raw = '';
            if ($existed) {
                $raw = @file_get_contents($this->path);
                if ($raw === false) {
                    Refusals::refuse('ledger_corrupt', $this->path . ': cannot read');
                }
            }
            $doc = $this->decode($raw, $existed);
            $this->prune($doc);
            // Called directly rather than through call_user_func: a by-reference
            // parameter is not passed by reference through call_user_func, so the
            // change would be applied to a copy and the ledger would never move.
            $result = $change($doc);
            $this->write(json_encode($doc, JSON_UNESCAPED_SLASHES) . "\n");
            return $result;
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }

    private function write($body)
    {
        $temp = $this->path . '.' . getmypid() . '.tmp';
        if (@file_put_contents($temp, $body) === false) {
            Refusals::refuse('ledger_unwritable', $this->path . ': cannot write');
        }
        if (!@rename($temp, $this->path)) {
            @unlink($temp);
            Refusals::refuse('ledger_unwritable', $this->path . ': cannot replace');
        }
    }

    private function decode($raw, $existed)
    {
        if (trim($raw) === '') {
            // A file this call created is a fresh ledger. A file that already
            // existed and is empty is a ledger someone emptied, and the zero
            // case is the one an attacker wants and a crash produces.
            if (!$existed) {
                return self::fresh();
            }
            Refusals::refuse('ledger_corrupt', $this->path . ': empty');
        }
        $doc = json_decode($raw, true);
        if (!is_array($doc)) {
            Refusals::refuse('ledger_corrupt', $this->path . ': not JSON');
        }
        if (!isset($doc['schemaVersion']) || $doc['schemaVersion'] !== self::SCHEMA) {
            $seen = isset($doc['schemaVersion']) ? json_encode($doc['schemaVersion']) : 'missing';
            Refusals::refuse('ledger_corrupt', $this->path . ': schemaVersion ' . $seen . ', expected ' . self::SCHEMA);
        }
        if (!isset($doc['counters']) || !is_array($doc['counters'])) {
            Refusals::refuse('ledger_corrupt', $this->path . ': counters is not an object');
        }
        if (!isset($doc['claims']) || !is_array($doc['claims'])) {
            Refusals::refuse('ledger_corrupt', $this->path . ': claims is not an object');
        }
        return $doc;
    }

    private static function fresh()
    {
        return array('schemaVersion' => self::SCHEMA, 'counters' => array(), 'claims' => array());
    }

    // Expired slots are dropped on every write, so a spike leaves no residue and
    // the document stays the size of the current window rather than the day.
    private function prune(array &$doc)
    {
        $now = $this->clock();
        foreach ($doc['claims'] as $key => $claim) {
            if (!isset($claim['until']) || $claim['until'] <= $now) {
                unset($doc['claims'][$key]);
            }
        }
        foreach ($doc['counters'] as $subject => $slot) {
            if (!isset($slot['expiresAt']) || $slot['expiresAt'] <= $now) {
                unset($doc['counters'][$subject]);
            }
        }
    }
}
