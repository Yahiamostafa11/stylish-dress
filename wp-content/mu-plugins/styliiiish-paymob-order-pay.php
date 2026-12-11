<?php
/**
 * Plugin Name: Styliiiish – Paymob on the order-pay page
 * Description: Orders from the React checkout are paid on /checkout/order-pay/. Paymob's embedded card form
 *              ("Pixel") only works on WooCommerce's cart checkout and stays on "Loading payments" there, so on
 *              that page we hide it and offer Paymob's hosted payment page instead (cards, Apple Pay, wallets).
 *              Cash on delivery is left as it is. The payment guard (styliiiish-paymob-payment-guard.php) still
 *              verifies every return before an order is marked paid.
 */

if (! defined('ABSPATH')) {
    exit;
}

function styliiiish_is_order_pay_request()
{
    if (function_exists('is_checkout_pay_page') && did_action('parse_request') && is_checkout_pay_page()) {
        return true;
    }
    // The pay form submits back to the same URL (and is handled before the page query is fully set up).
    if (isset($_GET['pay_for_order']) || isset($_POST['woocommerce_pay'])) {
        return true;
    }
    return (bool) preg_match('#/order-pay/\d+#', (string) ($_SERVER['REQUEST_URI'] ?? ''));
}

add_filter('woocommerce_available_payment_gateways', function ($gateways) {
    if (is_admin() || ! styliiiish_is_order_pay_request() || ! function_exists('WC')) {
        return $gateways;
    }

    unset($gateways['paymob-pixel']);

    if (! isset($gateways['paymob'])) {
        $all = WC()->payment_gateways()->payment_gateways();
        if (isset($all['paymob'])) {
            $paymob = $all['paymob'];
            $paymob->enabled = 'yes'; // in memory only, for this page; store settings are not changed
            $paymob->title = __('Debit/Credit Card, Apple Pay & Mobile Wallets (Paymob)', 'styliiiish');
            $paymob->description = __('You will be taken to Paymob\'s secure page to complete your payment.', 'styliiiish');
            $gateways = array('paymob' => $paymob) + $gateways;
        }
    }

    return $gateways;
}, 999);

// The embedded form's script would still load here and hide/disable the "Pay for order" button.
add_action('wp_enqueue_scripts', function () {
    if (styliiiish_is_order_pay_request()) {
        wp_dequeue_script('paymob-pixel-checkout');
        wp_deregister_script('paymob-pixel-checkout');
    }
}, 100);

// Orders placed while signed in to the site carry the account in _sty_account_id (see wc-order-bridge.php).
// Once the order is paid / confirmed, it is filed under that account so it shows in her orders.
add_action('woocommerce_order_status_changed', function ($orderId, $from, $to, $order) {
    if (! in_array($to, array('processing', 'on-hold', 'completed'), true) || ! $order instanceof WC_Order) {
        return;
    }
    $accountId = (int) $order->get_meta('_sty_account_id');
    if ($accountId > 0 && ! $order->get_customer_id() && get_userdata($accountId)) {
        $order->set_customer_id($accountId);
        $order->save();
    }
}, 20, 4);
