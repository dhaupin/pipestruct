<?php
// The trace is written before the forward, never assembled after the run.

namespace Pipestruct;

final class Trace
{
    const SCHEMA = 'trace: 1';

    public $pipe;
    public $tier;
    public $mode;
    public $budget;
    private $entries = array();

    public function __construct($pipe, $tier = 'private', $mode = 'live', $budget = null)
    {
        $this->pipe = $pipe;
        $this->tier = $tier;
        $this->mode = $mode;
        $this->budget = $budget;
    }

    public function plan(array $entry)
    {
        $this->entries[] = array_merge(array('phase' => 'plan'), $entry);
    }

    public function settle($event, $outcome)
    {
        $this->entries[] = array('phase' => 'settle', 'event' => $event, 'outcome' => $outcome);
    }

    public function entries()
    {
        return $this->entries;
    }

    public function toArray()
    {
        return array(
            'schema' => self::SCHEMA,
            'pipe' => $this->pipe,
            'tier' => $this->tier,
            'mode' => $this->mode,
            'budget' => $this->budget,
            'entries' => $this->entries,
        );
    }
}
