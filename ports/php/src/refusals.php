<?php
// The refusal vocabulary, read from the one address the spec names.
//
// A code must be registered before it can be raised. An unregistered one becomes
// unregistered_code rather than travelling to a caller as an invention, which is
// the same rule the engine and the Python port hold.

namespace Pipestruct;

class Refusal extends \RuntimeException
{
    /** @var string */
    public $refusalCode;
    /** @var bool */
    public $registered;
    /** @var string|null */
    public $detail;

    public function __construct($code, $detail = null)
    {
        $registered = Refusals::isRegistered($code);
        $this->refusalCode = $registered ? $code : 'unregistered_code';
        $this->registered = $registered;
        $text = $detail === null ? null : (is_string($detail) ? $detail : Refusals::show($detail));
        $this->detail = $text;

        $message = Refusals::prefix() . $this->refusalCode;
        if (!$registered) {
            $message .= ': ' . Refusals::show($code);
        }
        if ($text !== null && $text !== '') {
            $message .= ': ' . $text;
        }
        parent::__construct($message);
    }

    public function toArray()
    {
        return array('ok' => false, 'code' => Refusals::prefix() . $this->refusalCode, 'detail' => $this->detail);
    }
}

final class Refusals
{
    const SOURCE = 'spec/refusals.json';

    /** @var array|null */
    private static $codes = null;
    /** @var string|null */
    private static $prefix = null;

    private static function registry()
    {
        static $registry = null;
        if ($registry === null) {
            $path = dirname(__DIR__, 3) . '/spec/refusals.json';
            $raw = @file_get_contents($path);
            if ($raw === false) {
                throw new \RuntimeException('cannot read ' . $path);
            }
            $registry = json_decode($raw, true);
            if (!is_array($registry) || !isset($registry['codes']) || !is_array($registry['codes'])) {
                throw new \RuntimeException('malformed ' . $path);
            }
        }
        return $registry;
    }

    public static function prefix()
    {
        if (self::$prefix === null) {
            $registry = self::registry();
            self::$prefix = isset($registry['prefix']) && is_string($registry['prefix'])
                ? $registry['prefix'] : 'pipestruct_';
        }
        return self::$prefix;
    }

    public static function codes()
    {
        if (self::$codes === null) {
            $codes = self::registry()['codes'];
            // The file maps a code to its description, so the vocabulary is the
            // keys. A list would be the same vocabulary written twice.
            self::$codes = isset($codes[0]) ? array_values($codes) : array_keys($codes);
        }
        return self::$codes;
    }

    public static function isRegistered($code)
    {
        return is_string($code) && in_array($code, self::codes(), true);
    }

    /**
     * Name a value a refusal was handed without letting the name throw.
     *
     * A detail can be an array, an object or a resource. JSON is the first
     * choice because it is the wire's own shape; a type name is the last.
     */
    public static function show($value)
    {
        if (is_string($value)) {
            return $value;
        }
        if (is_int($value) || is_float($value)) {
            return (string) $value;
        }
        if (is_bool($value)) {
            return $value ? 'true' : 'false';
        }
        if ($value === null) {
            return 'null';
        }
        try {
            $json = json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        } catch (\Throwable $error) {
            $json = false;
        }
        if ($json !== false) {
            return $json;
        }
        if (is_object($value) && method_exists($value, '__toString')) {
            try {
                return (string) $value;
            } catch (\Throwable $error) {
                // fall through to the type name
            }
        }
        return '[unprintable ' . gettype($value) . ']';
    }

    /** @return never */
    public static function refuse($code, $detail = null)
    {
        throw new Refusal($code, $detail);
    }

    /**
     * What this port claims about its vocabulary, checked rather than asserted.
     *
     * Reading the file means the port cannot invent a code, and the probe proves
     * it: a code the file does not carry has to come back as unregistered_code
     * instead of travelling to a caller as an invention.
     */
    public static function vocabulary()
    {
        $probe = new Refusal('__probe_not_a_code__');
        $invented = array();
        foreach (self::codes() as $code) {
            if (!self::isRegistered($code)) {
                $invented[] = $code;
            }
        }
        return array(
            'source' => self::SOURCE,
            'codes' => count(self::codes()),
            'invented' => $invented,
            'rejects_unregistered' => $probe->refusalCode === 'unregistered_code',
        );
    }
}
