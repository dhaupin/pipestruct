<?php
// Virtual, file and srv never dial. http and forge do, behind a key and a
// transport the caller injects. Nothing in this class opens a socket.

namespace Pipestruct;

final class Renderings
{
    public static function create($transport = null, $files = null)
    {
        $store = $files instanceof \ArrayObject ? $files : new \ArrayObject();

        $dial = function ($name, $event) use ($transport) {
            if (!is_callable($transport)) {
                Refusals::refuse('unimplemented_transport', $name . ' needs an injected transport');
            }
            return call_user_func($transport, $name, $event);
        };

        return array(
            'virtual' => array(
                'name' => 'virtual',
                'dials' => false,
                'send' => function ($event) {
                    $payload = isset($event['payload']) ? $event['payload'] : null;
                    return array(
                        'ok' => true,
                        'rendering' => 'virtual',
                        'effect' => 'recorded',
                        'bytes' => $payload === null ? 0 : strlen((string) json_encode($payload)),
                    );
                },
            ),
            'file' => array(
                'name' => 'file',
                'dials' => false,
                'send' => function ($event) use ($store) {
                    $key = isset($event['key']) && $event['key'] !== null && $event['key'] !== ''
                        ? $event['key'] : $event['id'];
                    $store[$key] = isset($event['payload']) ? $event['payload'] : null;
                    return array('ok' => true, 'rendering' => 'file', 'key' => $key);
                },
            ),
            'srv' => array(
                'name' => 'srv',
                'dials' => false,
                'send' => function ($event) {
                    return array(
                        'ok' => true,
                        'rendering' => 'srv',
                        'frame' => json_encode(array(
                            'id' => $event['id'],
                            'key' => isset($event['key']) ? $event['key'] : null,
                            'op' => isset($event['op']) ? $event['op'] : null,
                        )),
                    );
                },
            ),
            'http' => array(
                'name' => 'http',
                'dials' => true,
                'send' => function ($event) use ($dial) {
                    return $dial('http', $event);
                },
            ),
            'forge' => array(
                'name' => 'forge',
                'dials' => true,
                'send' => function ($event) use ($dial) {
                    return $dial('forge', $event);
                },
            ),
        );
    }

    public static function resolve(array $renderings, $name, $tier = 'private', $armedKey = null)
    {
        // A name is an array key, and an array or an object is not one: the
        // lookup raises TypeError before the refusal can name it. The engine
        // and the Python port check the same door.
        if (!is_string($name) || $name === '') {
            Refusals::refuse('unknown_rendering', $name);
        }
        if (!isset($renderings[$name])) {
            Refusals::refuse('unknown_rendering', $name);
        }
        $rendering = $renderings[$name];
        // A staging run cannot dial. That pairing is the tier's whole reason to
        // exist, so it is checked before the arming key is.
        if ($rendering['dials'] && $tier === 'staging') {
            Refusals::refuse('staging_dials', $name);
        }
        if ($rendering['dials'] && ($armedKey === null || $armedKey === '')) {
            Refusals::refuse('unarmed_rendering', $name);
        }
        return $rendering;
    }
}
