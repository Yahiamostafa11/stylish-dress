<?php
/**
 * Plugin Name: Styliiiish – One buyer for the last piece
 * Description: Orders from the React checkout are paid later on /checkout/order-pay/, where WooCommerce does not
 *              check stock. When a buyer presses Pay, the pieces are held for her (WooCommerce's own stock hold,
 *              "Hold stock" minutes); if they are gone or held for someone else, payment does not start.
 *              Only works for products whose stock quantity is managed in WooCommerce.
 */

if (! defined('ABSPATH')) {
    exit;
}

use Automattic\WooCommerce\Checkout\Helpers\ReserveStock;

add_action('woocommerce_before_pay_action', function ($order) {
    global $wpdb;

    $ids = array();
    foreach ($order->get_items() as $item) {
        $product = $item->get_product();
        if ($product) {
            $ids[] = (int) $product->get_stock_managed_by_id();
        }
    }
    $ids = array_unique($ids);
    sort($ids); // same order for everyone, so two buyers never wait for each other

    // Held until this request ends: two buyers pressing Pay at the same moment are handled one after the other.
    $free = true;
    foreach ($ids as $id) {
        $free = $free && '1' === (string) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 10)', DB_NAME . '_stock_' . $id));
    }

    try {
        if (! $free) {
            throw new Exception('busy');
        }
        // Products were read before the lock: read their stock again.
        foreach ($order->get_items() as $item) {
            foreach (array_filter(array($item->get_product_id(), $item->get_variation_id())) as $id) {
                clean_post_cache($id);
                wc_delete_product_transients($id);
            }
        }
        styliiiish_release_own_holds($order, $ids);
        (new ReserveStock())->reserve_stock_for_order($order, (int) get_option('woocommerce_hold_stock_minutes') ?: 60);
    } catch (Exception $e) {
        if (WC()->session && ! WC()->session->has_session()) {
            WC()->session->set_customer_session_cookie(true); // otherwise the message is lost on the redirect
        }
        wc_add_notice('في فستان في طلبك اتباع أو محجوز لعميلة تانية بتدفع دلوقتي، فالدفع ما بدأش. / A dress in your order was just sold or is being paid for by another customer. You have not been charged.', 'error');
        wp_safe_redirect($order->get_checkout_payment_url());
        exit;
    }
}, 5);

// She changed her cart and ordered again: her earlier unpaid order must not hold the dress against her.
function styliiiish_release_own_holds($order, array $ids)
{
    global $wpdb;
    if (! $ids) {
        return;
    }
    $in = implode(',', array_map('intval', $ids));
    // phpcs:ignore WordPress.DB.PreparedSQL -- integers only
    $others = $wpdb->get_col("SELECT DISTINCT order_id FROM {$wpdb->wc_reserved_stock} WHERE product_id IN ($in) AND expires > NOW() AND order_id <> " . (int) $order->get_id());
    foreach ($others as $id) {
        $other = wc_get_order($id);
        if ($other instanceof WC_Order && $other->has_status('pending')
            && $order->get_billing_phone() !== '' && $other->get_billing_phone() === $order->get_billing_phone()
            && strcasecmp($other->get_billing_email(), $order->get_billing_email()) === 0) {
            (new ReserveStock())->release_stock_for_order($other);
        }
    }
}
