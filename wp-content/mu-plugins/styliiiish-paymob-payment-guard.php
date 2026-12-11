<?php
/**
 * Plugin Name: Styliiiish Paymob Payment Guard
 * Description: Hardens the Paymob callback (paymob-for-woocommerce 4.1.0) without editing the plugin:
 *              blocks SQL injection, unsigned order changes, and "paid" for the wrong amount/currency/order.
 *
 * Runs on the same hook as the plugin (woocommerce_api_paymob_callback) but at priority 1, so it sees
 * every callback first. Three holes in the plugin it closes:
 *
 *  1. SQL injection. For "pixel" orders the plugin builds
 *        "... WHERE pixel_identifier ='" . $merchant_order_id . "'"
 *     from the raw POST body, BEFORE any signature check. Anyone could read the database.
 *     -> every merchant order/intention id must be [A-Za-z0-9_-] or the request is refused.
 *
 *  2. Unsigned changes on the browser return (GET). Before checking the HMAC the plugin marks the order
 *     "failed" when ?errmsg= is present, and rewrites a zero total from ?amount_cents=.
 *     -> a GET callback must carry a valid HMAC, or nothing is touched.
 *
 *  3. Paid with the wrong money. Paymob's HMAC signs the transaction (amount, currency, transaction id,
 *     Paymob order id) but NOT merchant_order_id — the field the plugin uses to pick the WooCommerce
 *     order. A payer can take the signed return URL of a cheap payment, change merchant_order_id, and
 *     the plugin marks a different (expensive) order paid. Nothing compares the amount either.
 *     -> right before WooCommerce marks the order paid, the signed amount and currency must equal what
 *        this order asked for, and the signed transaction / Paymob order must not belong to another
 *        order. Otherwise the order goes "on-hold" for the owner to check, and the owner is emailed.
 */

if (!defined('ABSPATH')) {
    exit;
}

/** Signed transaction facts for the callback being handled, or null outside a Paymob callback. */
$GLOBALS['styliiiish_paymob_signed'] = null;

function styliiiish_paymob_valid_ref($value): bool {
    return is_string($value) && preg_match('/^[A-Za-z0-9_\-]{1,120}$/', $value) === 1;
}

/** Every merchant_order_id / merchant_intention_id / pixel_identifier anywhere in the payload must look like an id. */
function styliiiish_paymob_refs_ok($data): bool {
    if (!is_array($data)) {
        return true;
    }
    foreach ($data as $key => $value) {
        if (in_array((string) $key, ['merchant_order_id', 'merchant_intention_id', 'pixel_identifier', 'special_reference'], true)
            && $value !== null && $value !== '' && !styliiiish_paymob_valid_ref(is_scalar($value) ? (string) $value : null)) {
            return false;
        }
        if (is_array($value) && !styliiiish_paymob_refs_ok($value)) {
            return false;
        }
    }
    return true;
}

function styliiiish_paymob_refuse(int $code, string $why): void {
    error_log('[styliiiish-paymob-guard] refused callback: ' . $why . ' from ' . ($_SERVER['REMOTE_ADDR'] ?? '?'));
    status_header($code);
    nocache_headers();
    echo 'refused';
    exit;
}

function styliiiish_paymob_hmac_key(): string {
    $options = get_option('woocommerce_paymob_settings');
    return isset($options['hmac_hidden']) ? (string) $options['hmac_hidden'] : '';
}

/** Minor units per currency unit (Paymob Oman and other 3-decimal currencies use 1000). */
function styliiiish_paymob_minor_units(string $currency): int {
    return in_array(strtoupper($currency), ['OMR', 'KWD', 'BHD', 'JOD', 'TND', 'LYD', 'IQD'], true) ? 1000 : 100;
}

add_action('woocommerce_api_paymob_callback', function () {
    if (!class_exists('Paymob')) {
        return; // Plugin not loaded; nothing to guard.
    }
    $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? ''));
    $key = styliiiish_paymob_hmac_key();

    if ($method === 'GET') {
        if (!styliiiish_paymob_refs_ok($_GET)) {
            styliiiish_paymob_refuse(400, 'bad merchant_order_id (GET)');
        }
        // Signed return? (Same check the plugin runs — but before it changes anything.)
        $signed = $key !== '' && isset($_GET['hmac']) && Paymob::verifyHmac($key, wp_unslash($_GET));
        if (!$signed) {
            $url = add_query_arg('gatewayerror', rawurlencode(__('Sorry, the payment could not be verified. Please try again.', 'woocommerce')), wc_get_checkout_url());
            if (!empty($_GET['afterpayment'])) {
                wp_send_json_success(['url' => $url]);
            }
            wp_safe_redirect($url);
            exit;
        }
        $GLOBALS['styliiiish_paymob_signed'] = [
            'txn'      => (string) ($_GET['id'] ?? ''),
            'pm_order' => (string) ($_GET['order'] ?? ''),
            'cents'    => (int) ($_GET['amount_cents'] ?? -1),
            'currency' => strtoupper((string) ($_GET['currency'] ?? '')),
            'via'      => 'return',
        ];
        return;
    }

    if ($method === 'POST') {
        $json = json_decode((string) file_get_contents('php://input'), true);
        if (!styliiiish_paymob_refs_ok($json)) {
            styliiiish_paymob_refuse(400, 'bad merchant_order_id (POST)');
        }
        // Accept-style TRANSACTION webhook: signed with the request's ?hmac=.
        if (is_array($json) && ($json['type'] ?? '') === 'TRANSACTION' && isset($json['obj']) && is_array($json['obj'])
            && !empty($_REQUEST['hmac']) && $key !== '') {
            $obj = $json['obj'];
            if (Paymob::verifyHmac($key, $json, null, (string) wp_unslash($_REQUEST['hmac']))) {
                $GLOBALS['styliiiish_paymob_signed'] = [
                    'txn'      => (string) ($obj['id'] ?? ''),
                    'pm_order' => (string) ($obj['order']['id'] ?? ''),
                    'cents'    => (int) ($obj['amount_cents'] ?? -1),
                    'currency' => strtoupper((string) ($obj['currency'] ?? '')),
                    'via'      => 'webhook',
                ];
            }
        }
        // Intention ("flash") webhooks are bound to the order by the plugin itself
        // (intention id + amount must match the order's own meta), so they pass through.
    }
}, 1);

/** Another order already carries this Paymob transaction / Paymob order? */
function styliiiish_paymob_used_elsewhere(int $orderId, string $metaKey, string $value): bool {
    if ($value === '') {
        return false;
    }
    $ids = wc_get_orders([
        'limit'      => 2,
        'return'     => 'ids',
        'status'     => array_keys(wc_get_order_statuses()),
        'meta_query' => [['key' => $metaKey, 'value' => $value]],
    ]);
    foreach ((array) $ids as $id) {
        if ((int) $id !== $orderId) {
            return true;
        }
    }
    return false;
}

add_action('woocommerce_pre_payment_complete', function ($orderId) {
    $signed = $GLOBALS['styliiiish_paymob_signed'] ?? null;
    if (!is_array($signed)) {
        return; // Not a Paymob signed callback (other gateways, admin actions) — not our business.
    }
    $order = wc_get_order($orderId);
    if (!$order) {
        return;
    }

    $currency = strtoupper((string) $order->get_currency());
    $units = styliiiish_paymob_minor_units($currency);
    // What this order asked Paymob for when the payment was created. Fallback: its total
    // (refused if the plugin already rewrote the total from an unsigned "discount").
    $expected = (int) $order->get_meta('PaymobCentsAmount', true);
    if ($expected <= 0 && !$order->get_meta('_paymob_discount_applied')) {
        $expected = (int) round(((float) $order->get_total()) * $units);
    }

    $problems = [];
    if ($signed['currency'] !== $currency) {
        $problems[] = sprintf('currency paid %s, order is %s', $signed['currency'] ?: '?', $currency);
    }
    if ($expected <= 0 || $signed['cents'] !== $expected) {
        $problems[] = sprintf('amount paid %s, order asked for %s',
            number_format($signed['cents'] / $units, 2), $expected > 0 ? number_format($expected / $units, 2) : '?');
    }
    if (styliiiish_paymob_used_elsewhere((int) $orderId, '_sty_paymob_txn', $signed['txn'])
        || styliiiish_paymob_used_elsewhere((int) $orderId, 'PaymobTransactionId', $signed['txn'])) {
        $problems[] = 'Paymob transaction ' . $signed['txn'] . ' was already used for another order';
    }
    if (styliiiish_paymob_used_elsewhere((int) $orderId, '_sty_paymob_order', $signed['pm_order'])) {
        $problems[] = 'Paymob order ' . $signed['pm_order'] . ' was already used for another order';
    }

    if (!$problems) {
        $order->update_meta_data('_sty_paymob_txn', $signed['txn']);
        $order->update_meta_data('_sty_paymob_order', $signed['pm_order']);
        $order->update_meta_data('_sty_paymob_verified', $signed['cents'] . ' ' . $signed['currency']);
        $order->save();
        return;
    }

    $why = implode('; ', $problems);
    $order->update_status('on-hold', 'Payment NOT accepted automatically (Styliiiish payment guard): ' . $why
        . '. Check this transaction in the Paymob dashboard before shipping.');
    error_log('[styliiiish-paymob-guard] order #' . $orderId . ' put on hold: ' . $why);
    wp_mail(
        get_option('admin_email'),
        'Styliiiish: payment for order #' . $order->get_order_number() . ' needs checking',
        "Paymob reported a payment for order #{$order->get_order_number()} that does not match it:\n\n{$why}\n\n"
        . "Paymob transaction: {$signed['txn']}\nThe order was put on hold and NOT marked as paid. "
        . "Check it in the Paymob dashboard before shipping anything.\n\n" . $order->get_edit_order_url()
    );

    // Abort WooCommerce's payment_complete(): it catches this and leaves the order unpaid.
    throw new Exception('Styliiiish payment guard: ' . $why);
}, 1);
