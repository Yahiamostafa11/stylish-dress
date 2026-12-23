<?php
/**
 * Meta Pixel 1174407955432554 (media buyer) on the WooCommerce thank-you page: sends Purchase with the real
 * order total. The React storefront sends every other event (see react-frontend/src/lib/pixel.js).
 * The Facebook for WooCommerce plugin's own pixel (old id 1264680378888335) is switched off below; the plugin keeps
 * syncing the product catalog. trackSingle = only this pixel.
 * eventID = order id, so a refresh of the page is not counted twice.
 */
if (!defined('ABSPATH')) {
    exit;
}

const STY_META_PIXEL_ID = '1174407955432554';

// One pixel only: stop the plugin's pixel/events (catalog sync is not affected).
add_filter('facebook_for_woocommerce_integration_pixel_enabled', '__return_false');

add_action('wp_footer', function () {
    if (!function_exists('is_order_received_page') || !is_order_received_page()) {
        return;
    }
    $orderId = absint(get_query_var('order-received'));
    $order = $orderId ? wc_get_order($orderId) : null;
    if (!$order || $order->has_status(['failed', 'cancelled', 'pending'])) {
        return;
    }
    $key = isset($_GET['key']) ? wc_clean(wp_unslash($_GET['key'])) : '';
    if ($key === '' || !hash_equals($order->get_order_key(), $key)) {
        return;
    }
    $ids = [];
    $num = 0;
    foreach ($order->get_items() as $item) {
        $ids[] = (string) $item->get_product_id();
        $num += (int) $item->get_quantity();
    }
    $params = [
        'value' => (float) $order->get_total(),
        'currency' => $order->get_currency() ?: 'EGP',
        'content_ids' => array_values(array_unique($ids)),
        'content_type' => 'product',
        'num_items' => $num,
    ];
    ?>
<script>
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '<?php echo esc_js(STY_META_PIXEL_ID); ?>');
fbq('trackSingle', '<?php echo esc_js(STY_META_PIXEL_ID); ?>', 'PageView');
fbq('trackSingle', '<?php echo esc_js(STY_META_PIXEL_ID); ?>', 'Purchase', <?php echo wp_json_encode($params); ?>, {eventID: 'order_<?php echo (int) $order->get_id(); ?>'});
</script>
    <?php
}, 99);
