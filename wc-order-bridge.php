<?php
/**
 * Trusted server-to-server bridge used only by the Laravel backend
 * (routes/checkout.php) to create a real WooCommerce order.
 *
 * Why this exists instead of the WooCommerce REST API: the REST API's
 * Basic Auth mode requires HTTPS, and this box only runs plain HTTP
 * locally — the REST-correct alternative is OAuth1.0a request signing,
 * which is a lot of surface area for one internal call. Since Laravel and
 * WordPress already share this filesystem/host, it's simpler and safer to
 * boot WordPress directly and call wc_create_order() — the real WooCommerce
 * order API — rather than hand-writing rows into the HPOS order tables.
 *
 * This is NOT a public endpoint: every request must carry the shared
 * secret from wp-config.php (STYLIIISH_ORDER_BRIDGE_SECRET) in the
 * X-Bridge-Secret header, or it's rejected before WordPress even loads
 * further logic than wp-load.php itself.
 */

header('Content-Type: application/json');

// WordPress core emits a stray leading byte (BOM) before any output reaches
// here on this install — harmless for HTML pages, but it silently breaks
// strict JSON parsing on the Laravel side. Buffer everything and discard
// whatever WordPress's own bootstrap printed, so only our own json_encode()
// output ever reaches the response body.
ob_start();

function bridge_clean_all_buffers(): void {
    // WordPress's own bootstrap/plugins may have opened additional nested
    // output buffers by this point — pop every level, not just our own,
    // so nothing they wrote (e.g. a stray leading BOM byte) reaches the client.
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
}

/**
 * WooCommerce's own flat-rate shipping for this order's governorate (cheapest if a zone has several).
 * Null when the zone has none.
 */
function bridge_shipping_rate(WC_Order $order, string $country, string $state, string $city): ?WC_Shipping_Rate {
    $contents = [];
    $cost = 0;
    foreach ($order->get_items() as $id => $item) {
        $contents[$id] = ['data' => $item->get_product(), 'quantity' => $item->get_quantity(), 'line_total' => (float) $item->get_total()];
        $cost += (float) $item->get_total();
    }
    $package = [
        'contents' => $contents,
        'contents_cost' => $cost,
        'applied_coupons' => [],
        'user' => ['ID' => 0],
        'destination' => ['country' => $country, 'state' => $state, 'postcode' => '', 'city' => $city, 'address' => ''],
    ];
    $best = null;
    foreach (WC_Shipping_Zones::get_zone_matching_package($package)->get_shipping_methods(true) as $method) {
        if ($method->id !== 'flat_rate') {
            continue;
        }
        foreach ($method->get_rates_for_package($package) as $rate) {
            if ($best === null || (float) $rate->get_cost() < (float) $best->get_cost()) {
                $best = $rate;
            }
        }
    }
    return $best;
}

function bridge_fail(int $httpCode, string $message): void {
    http_response_code($httpCode);
    bridge_clean_all_buffers();
    echo json_encode(['error' => $message]);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    bridge_fail(405, 'POST only');
}

define('WP_USE_THEMES', false);
require __DIR__ . '/wp-load.php';

if (!defined('STYLIIISH_ORDER_BRIDGE_SECRET') || STYLIIISH_ORDER_BRIDGE_SECRET === '') {
    bridge_fail(500, 'Bridge secret not configured on the WordPress side');
}

$givenSecret = $_SERVER['HTTP_X_BRIDGE_SECRET'] ?? '';
if (!hash_equals(STYLIIISH_ORDER_BRIDGE_SECRET, $givenSecret)) {
    bridge_fail(401, 'Invalid bridge secret');
}

if (!class_exists('WooCommerce')) {
    bridge_fail(500, 'WooCommerce is not active');
}

$raw = file_get_contents('php://input');
$payload = json_decode($raw, true);
if (!is_array($payload)) {
    bridge_fail(400, 'Invalid JSON body');
}

$customer = $payload['customer'] ?? [];
$items = $payload['items'] ?? [];

if (!is_array($items) || count($items) === 0) {
    bridge_fail(422, 'Order must have at least one item');
}
foreach (['name', 'email', 'phone', 'address_1', 'city'] as $field) {
    if (empty($customer[$field])) {
        bridge_fail(422, "Missing customer.$field");
    }
}

// Everything is checked before an order exists, so a refused order leaves nothing behind.
$isEn = ($payload['lang'] ?? 'ar') === 'en';
$say = fn (string $ar, string $en): string => $isEn ? $en : $ar;
$gone = $say('في فستان في السلة مبقاش متوفر. راجعي السلة وشيليه عشان تكملي.', 'A dress in your cart is no longer available. Remove it from the cart to continue.');
$lineProducts = [];
$wanted = []; // stock owner id => pieces asked for, over all lines
foreach ($items as $i => $line) {
    $productId = (int) ($line['product_id'] ?? 0);
    $variationId = (int) ($line['variation_id'] ?? 0);
    $quantity = max(1, (int) ($line['quantity'] ?? 1));
    $parent = $productId ? wc_get_product($productId) : null;
    $product = $variationId ? wc_get_product($variationId) : $parent;

    if ($variationId && (!$product || $product->get_parent_id() !== $productId)) {
        bridge_fail(422, "variation_id $variationId does not belong to product_id $productId");
    }
    // Drafts, deleted dresses and customers' own listings (امنحي) are not sold here.
    if (!$parent || $parent->is_type('variation') || $parent->get_status() !== 'publish' || $product->get_status() !== 'publish'
        || has_term('amnahi', 'product_cat', $productId) || $product->get_price() === '') {
        bridge_fail(409, $gone);
    }
    // Rent / new / used have different prices: the order must say which one.
    if (!$variationId && $parent->is_type('variable') && count(array_filter($parent->get_variation_attributes()['pa_product-condition'] ?? [])) > 1) {
        bridge_fail(422, $say('اختاري نوع الفستان (إيجار أو شراء) الأول.', 'Choose how you want the dress (rent or buy) first.'));
    }
    if (!$product->is_in_stock()) {
        bridge_fail(409, $gone);
    }
    if ($product->managing_stock() && !$product->backorders_allowed()) {
        $owner = $product->get_stock_managed_by_id();
        $wanted[$owner] = ($wanted[$owner] ?? 0) + $quantity;
        $left = (int) $product->get_stock_quantity();
        if ($wanted[$owner] > $left) {
            bridge_fail(409, $say("الكمية المطلوبة أكتر من المتاح: فاضل $left بس من فستان في السلة.", "Only $left left of a dress in your cart."));
        }
    }
    if (isset($line['price']) && abs((float) $line['price'] - (float) $product->get_price()) > 0.009) {
        bridge_fail(409, $say('سعر فستان في السلة اتغير. راجعي السعر الجديد وبعدين كملي.', 'The price of a dress in your cart has changed. Check the new price, then continue.'));
    }
    $lineProducts[$i] = $product;
}

$order = null;
try {
    $order = wc_create_order();

    $nameParts = explode(' ', trim($customer['name']), 2);
    $address = [
        'first_name' => $nameParts[0],
        'last_name'  => $nameParts[1] ?? '',
        'email'      => sanitize_email($customer['email']),
        'phone'      => sanitize_text_field($customer['phone']),
        'address_1'  => sanitize_text_field($customer['address_1']),
        'city'       => sanitize_text_field($customer['city']),
        'country'    => sanitize_text_field($customer['country'] ?? 'EG'),
        'state'      => sanitize_text_field($customer['state'] ?? ''),
    ];
    // Laravel only sends customer_id after verifying the shopper's login token.
    // Not set as the order's customer yet: WooCommerce would then only let a logged-in WordPress user pay it,
    // and our shoppers sign in to the React site, not WordPress. It is attached once the order is paid
    // (wp-content/mu-plugins/styliiiish-paymob-order-pay.php).
    $customerId = isset($payload['customer_id']) ? (int) $payload['customer_id'] : 0;
    if ($customerId > 0 && get_userdata($customerId)) {
        $order->update_meta_data('_sty_account_id', $customerId);
    }

    $order->set_address($address, 'billing');
    $order->set_address($address, 'shipping');

    foreach ($items as $i => $line) {
        $productId = isset($line['product_id']) ? (int) $line['product_id'] : 0;
        $variationId = isset($line['variation_id']) ? (int) $line['variation_id'] : 0;
        $quantity = isset($line['quantity']) ? max(1, (int) $line['quantity']) : 1;

        // A "ready size" line targets the specific WC_Product_Variation the
        // customer picked (admin-defined sizes) — add_product() understands
        // variation products directly and records the size attribute on the
        // order line automatically. A "custom measurements" line has no
        // variation_id and adds the parent/simple product instead.
        $product = $lineProducts[$i];

        $itemId = $order->add_product($product, $quantity);
        if (!$itemId) {
            $order->delete(true);
            bridge_fail(500, "Could not add product $productId to the order");
        }

        $orderItem = $order->get_item($itemId);
        // Skip for ready-size lines: add_product() with a WC_Product_Variation
        // already records the size as a real product attribute, which the
        // order screen displays automatically ("Size: XL") — adding it again
        // here as custom meta would just show the same line twice.
        // A custom-measurements line that is booked on an offer variation (Rent / New …,
        // so it is charged that offer's price) is flagged custom_size and keeps its measurements.
        $isCustomSize = !empty($line['custom_size']);
        if ($orderItem && $isCustomSize && $variationId) {
            // The variation was only chosen to carry the offer's price — don't show its (arbitrary) size.
            $orderItem->delete_meta_data('pa_size');
            $orderItem->save();
        }
        if ($orderItem && (!$variationId || $isCustomSize) && !empty($line['measurements']) && is_array($line['measurements'])) {
            foreach ($line['measurements'] as $label => $value) {
                if ($value === '' || $value === null) {
                    continue;
                }
                $orderItem->add_meta_data(sanitize_text_field((string) $label), sanitize_text_field((string) $value), true);
            }
            $orderItem->save();
        }
        if ($orderItem && !empty($line['notes'])) {
            $orderItem->add_meta_data(__('Notes', 'styliiiish'), sanitize_textarea_field((string) $line['notes']), true);
            $orderItem->save();
        }
    }

    // Shipping by governorate. The website always sends one; app versions that don't yet still create the order,
    // with a note so the team knows the fee was not charged.
    if ($address['state'] !== '') {
        $rate = bridge_shipping_rate($order, $address['country'], $address['state'], $address['city']);
        if (!$rate) {
            $order->delete(true);
            bridge_fail(422, 'We do not ship to this governorate yet.');
        }
        $shippingItem = new WC_Order_Item_Shipping();
        $shippingItem->set_shipping_rate($rate);
        $shippingItem->set_method_title('الشحن');
        $order->add_item($shippingItem);
    } else {
        $order->add_order_note('لم يتم تحديد المحافظة: مصاريف الشحن غير مضافة على الطلب.');
    }

    // Display currency (prices shown to her in another currency; the charge is EGP). Set by Laravel from our own rates.
    $displayCurrency = isset($payload['display_currency']) ? strtoupper((string) $payload['display_currency']) : '';
    $displayRate = isset($payload['display_rate']) ? (float) $payload['display_rate'] : 0;
    if (preg_match('/^[A-Z]{3}$/', $displayCurrency) && $displayRate > 0) {
        $order->update_meta_data('_sty_display_currency', $displayCurrency);
        $order->update_meta_data('_sty_display_rate', $displayRate); // 1 EGP = rate × currency
        $order->update_meta_data('_sty_display_rate_time', (int) ($payload['display_rate_time'] ?? time()));
    }

    $order->set_created_via('styliiiish-react-checkout');
    $order->calculate_totals();
    $order->set_status('pending');
    $order->save();

    $result = json_encode([
        'order_id'  => $order->get_id(),
        'order_key' => $order->get_order_key(),
        'total'     => $order->get_total(),
        'currency'  => $order->get_currency(),
        // the plain order-pay URL (with pay_for_order=true): without it WooCommerce shows only the order summary, no payment options
        'pay_url'   => $order->get_checkout_payment_url(),
    ]);
    bridge_clean_all_buffers();
    echo $result;
} catch (Throwable $e) {
    error_log('[wc-order-bridge] ' . $e->getMessage());
    if ($order instanceof WC_Order && $order->get_id()) {
        $order->delete(true);
    }
    bridge_fail(500, 'Order creation failed: ' . $e->getMessage());
}
