<?php
/**
 * Plugin Name: Pipestruct read gate
 * Description: A read gate for WordPress, built on the PHP port's Throttle. Ships off; enable with PIPESTRUCT_GATE=1.
 * Version: 0.1.0
 * Requires PHP: 8.0
 *
 * Drop this in `wp-content/mu-plugins/` (or require it from a plugin) and set
 *
 *     define('PIPESTRUCT_GATE', '1');
 *
 * in `wp-config.php`. Nothing else changes: the gate is off until that constant
 * is there, because a limiter that ships on is a limiter that takes a site down
 * on the day it is installed.
 *
 * Two constants are worth knowing:
 *
 *   PIPESTRUCT_GATE_HOOK     `parse_request` (default) or `template_redirect`.
 *                            The first decides before the query runs; the second
 *                            decides after, which is what the guide warns about.
 *   PIPESTRUCT_GATE_LIMIT    reads per window, per subject. Default 60.
 *
 * The port is `require_once`-ed, not autoloaded: shared hosting, one process per
 * request, no composer. That is the reason the port exists.
 */

namespace Pipestruct\WordPress;

use Pipestruct\Ledger;
use Pipestruct\Examples\Throttle;

if (!defined('ABSPATH')) {
    exit;
}

const PORT_BOOTSTRAP = __DIR__ . '/../src/bootstrap.php';
const PORT_THROTTLE = __DIR__ . '/../examples/throttle.php';

final class Gate
{
    private static $throttle = null;
    private static $verdict = null;

    public static function enabled()
    {
        if (defined('PIPESTRUCT_GATE') && PIPESTRUCT_GATE) {
            return true;
        }
        return getenv('PIPESTRUCT_GATE') === '1';
    }

    public static function hook()
    {
        $hook = defined('PIPESTRUCT_GATE_HOOK') ? PIPESTRUCT_GATE_HOOK : getenv('PIPESTRUCT_GATE_HOOK');
        return $hook === 'template_redirect' ? 'template_redirect' : 'parse_request';
    }

    /**
     * A request this gate refuses to count. Every exemption is here with its
     * reason, because an exemption nobody can explain is a hole.
     */
    public static function exempt()
    {
        if (is_admin()) {
            return 'admin traffic is the operator\'s own work';
        }
        if (wp_doing_ajax() || wp_doing_cron()) {
            return 'ajax and cron are machine traffic with their own counters';
        }
        if (defined('REST_REQUEST') && REST_REQUEST) {
            return 'rest routes are gated per route, not per request';
        }
        if (is_user_logged_in()) {
            return 'a logged-in editor must not be throttled by their own page views';
        }
        if (isset($_SERVER['REQUEST_METHOD']) && strtoupper($_SERVER['REQUEST_METHOD']) !== 'GET') {
            return 'writes are a different instrument with a different number';
        }
        if (isset($_GET['wc-ajax'])) {
            return 'cart fragments fire on page load; a page-view window breaks a shopper';
        }
        return null;
    }

    /** The strictest subject wins: an address and a route answer different questions. */
    public static function subjects()
    {
        $address = isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : 'unknown';
        $path = isset($_SERVER['REQUEST_URI']) ? parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) : '/';
        return array('addr:' . $address, 'route:' . $path);
    }

    public static function throttle()
    {
        if (self::$throttle === null) {
            $dir = wp_upload_dir();
            $path = trailingslashit($dir['basedir']) . 'pipestruct-ledger.json';
            $limit = defined('PIPESTRUCT_GATE_LIMIT')
                ? (int) PIPESTRUCT_GATE_LIMIT
                : (int) (getenv('PIPESTRUCT_GATE_LIMIT') ?: 60);
            self::$throttle = new Throttle(new Ledger($path), array(
                'limit' => $limit,
                'windowMs' => 60000,
                // A page view has no work to coalesce: two readers of the same
                // page are two readers, so there is no claim key here.
                'debounceMs' => 0,
                'retryAfter' => 30,
            ));
        }
        return self::$throttle;
    }

    public static function decide()
    {
        if (!self::enabled()) {
            return;
        }
        $exempt = self::exempt();
        if ($exempt !== null) {
            self::header('exempt');
            return;
        }
        $throttle = self::throttle();
        $verdict = $throttle->before(self::subjects(), null);
        self::$verdict = $verdict;
        self::header($verdict['action']);

        if ($verdict['action'] === 'drop') {
            // The measurement the guide claims, in the response: how many
            // queries this refusal avoided. On `parse_request` it is zero.
            self::header((string) get_num_queries(), 'X-Pipestruct-Queries');
            self::refuse($verdict['retryAfter'], $verdict['reason']);
        }
    }

    public static function receipt()
    {
        if (self::$verdict === null) {
            return;
        }
        // `after` observes and writes nothing back, so the receipt goes to the
        // debug log rather than to the visitor.
        error_log('[pipestruct] ' . wp_json_encode(self::throttle()->after(self::$verdict)));
    }

    private static function header($value, $name = 'X-Pipestruct-Action')
    {
        if (!headers_sent()) {
            header($name . ': ' . $value);
        }
    }

    private static function refuse($retryAfter, $reason)
    {
        $retryAfter = max(1, (int) $retryAfter);
        status_header(429);
        header('Retry-After: ' . $retryAfter);
        nocache_headers();
        wp_die(
            esc_html(sprintf(
                /* translators: %d: seconds to wait */
                __('This page is busy. Try again in %d seconds.', 'pipestruct'),
                $retryAfter
            )),
            esc_html__('Busy', 'pipestruct'),
            array('response' => 429)
        );
    }
}

require_once PORT_BOOTSTRAP;
require_once PORT_THROTTLE;

add_action(Gate::hook(), array(Gate::class, 'decide'), 1);
add_action('shutdown', array(Gate::class, 'receipt'), 99);
