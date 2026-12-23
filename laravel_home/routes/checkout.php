<?php

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Checkout — cart-to-order handoff
|--------------------------------------------------------------------------
|
| The cart itself lives entirely client-side in React (localStorage), same
| pattern as favorites. This file only handles the one step that has to
| happen server-side: turning a reviewed cart into a real WooCommerce order.
|
| Order creation is delegated to wc-order-bridge.php (WordPress webroot) over
| HTTP with a shared secret — see config('styliiiish.commerce') for why that
| exists instead of the WooCommerce REST API or a hand-rolled table insert.
| This route is a thin validator + relay in front of that bridge; it never
| touches payment gateway credentials itself.
*/

$checkoutCors = function ($response) {
    return $response
        ->header('Access-Control-Allow-Origin', styCorsOrigin())
        ->header('Vary', 'Origin')
        ->header('Access-Control-Allow-Methods', 'POST, OPTIONS')
        ->header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
};

// Every order sends a WhatsApp message to the phone typed in the form, so unlimited orders would mean
// spam (and cost). Per IP: 5 a minute, 20 an hour. Per phone number: 6 an hour.
/**
 * A phone number we can really reach, or null: an Egyptian mobile (01xxxxxxxxx, any usual way of writing it) or an
 * international number starting with + or 00. Arabic digits are accepted.
 */
function styCheckoutPhone(string $raw): ?string
{
    $raw = strtr($raw, ['٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4', '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9']);
    $phone = preg_replace('/^00/', '+', (string) preg_replace('/[\s().\-]+/u', '', $raw));
    if (preg_match('/^(?:\+?20|0)?(1[0125]\d{8})$/', $phone, $m)) {
        return '0' . $m[1];
    }

    return preg_match('/^\+(?!20)[1-9]\d{7,14}$/', $phone) ? $phone : null;
}

RateLimiter::for('cart-check', fn (Request $r) => Limit::perMinute(60)->by('cart-check|' . $r->ip()));
RateLimiter::for('order-status', fn (Request $r) => Limit::perMinute(30)->by('order-status|' . $r->ip()));
RateLimiter::for('checkout', fn (Request $r) => [
    Limit::perMinute(5)->by('checkout-ip|' . $r->ip()),
    Limit::perHour(20)->by('checkout-ip-h|' . $r->ip()),
    Limit::perHour(6)->by('checkout-phone|' . (is_scalar($r->input('customer.phone')) ? styCheckoutPhone((string) $r->input('customer.phone')) : null)),
]);

/**
 * Shipping fee per Egyptian governorate, straight from WooCommerce's shipping zones: ['EGC' => 80.0, ...].
 * For display on the checkout page; the order itself is priced by WooCommerce in wc-order-bridge.php.
 * A governorate whose cost is a formula (not a plain number) is left out.
 */
function styShippingFees(): array
{
    return Cache::remember('sty-shipping-fees', 300, function () {
        $rows = DB::table('wp_woocommerce_shipping_zones as z')
            ->join('wp_woocommerce_shipping_zone_locations as l', 'l.zone_id', '=', 'z.zone_id')
            ->join('wp_woocommerce_shipping_zone_methods as m', 'm.zone_id', '=', 'z.zone_id')
            ->where('l.location_type', 'state')->where('l.location_code', 'like', 'EG:%')
            ->where('m.is_enabled', 1)->where('m.method_id', 'flat_rate')
            ->orderBy('z.zone_order')->orderBy('z.zone_id')->orderBy('m.method_order')
            ->get(['l.location_code', 'm.instance_id']);

        $fees = [];
        $costs = [];
        foreach ($rows as $row) {
            $id = (int) $row->instance_id;
            if (!array_key_exists($id, $costs)) {
                $settings = @unserialize((string) DB::table('wp_options')
                    ->where('option_name', "woocommerce_flat_rate_{$id}_settings")->value('option_value'), ['allowed_classes' => false]);
                $costs[$id] = is_array($settings) ? trim((string) ($settings['cost'] ?? '')) : '';
            }
            $state = substr($row->location_code, 3);
            if (is_numeric($costs[$id]) && !isset($fees[$state])) {
                $fees[$state] = (float) $costs[$id];
            }
        }

        return $fees;
    });
}

Route::get('/api/shipping-fees', fn () => $checkoutCors(response()->json(['data' => (object) styShippingFees()])));

// Was this order paid? The site keeps the cart until it is. The order key (given only to the buyer) is required,
// and nothing but the state is returned.
Route::post('/api/order-status', function (Request $request) use ($checkoutCors) {
    $data = $request->validate([
        'order_id' => ['required', 'integer', 'min:1'],
        'order_key' => ['required', 'string', 'max:100'],
    ]);
    $row = DB::table('wp_wc_orders as o')
        ->join('wp_wc_order_operational_data as d', 'd.order_id', '=', 'o.id')
        ->where('o.id', $data['order_id'])
        ->first(['o.status', 'd.order_key']);
    $status = $row && hash_equals((string) $row->order_key, $data['order_key']) ? $row->status : null;

    return $checkoutCors(response()->json(['state' => match ($status) {
        null, 'trash', 'wc-cancelled', 'wc-checkout-draft' => 'closed',
        'wc-pending', 'wc-failed' => 'open',
        default => 'paid',
    }]));
})->middleware('throttle:order-status');

// Today's price and stock of what is in the cart (the cart itself is kept in her browser). `max` = pieces left, null = not counted.
Route::post('/api/cart-check', function (Request $request) use ($checkoutCors) {
    $lines = $request->validate([
        'items' => ['required', 'array', 'min:1', 'max:50'],
        'items.*.product_id' => ['required', 'integer', 'min:1'],
        'items.*.variation_id' => ['nullable', 'integer', 'min:1'],
    ])['items'];

    $productIds = array_unique(array_map(fn ($l) => (int) $l['product_id'], $lines));
    $ids = array_unique(array_merge($productIds, array_map(fn ($l) => (int) ($l['variation_id'] ?? 0), $lines)));
    $posts = DB::table('wp_posts')->whereIn('ID', $ids)->whereIn('post_type', ['product', 'product_variation'])
        ->where('post_status', 'publish')->get(['ID', 'post_parent', 'post_type'])->keyBy('ID');
    $meta = [];
    foreach (DB::table('wp_postmeta')->whereIn('post_id', $ids)
        ->whereIn('meta_key', ['_price', '_stock_status', '_manage_stock', '_stock', '_backorders'])
        ->orderBy('meta_id')->get(['post_id', 'meta_key', 'meta_value']) as $m) {
        $meta[$m->post_id][$m->meta_key] ??= $m->meta_value;
    }
    $p2p = DB::table('wp_term_relationships as r')->join('wp_term_taxonomy as x', 'x.term_taxonomy_id', '=', 'r.term_taxonomy_id')
        ->join('wp_terms as t', 't.term_id', '=', 'x.term_id')->where('x.taxonomy', 'product_cat')->where('t.slug', 'amnahi')
        ->whereIn('r.object_id', $productIds)->pluck('r.object_id')->flip();

    return $checkoutCors(response()->json(['data' => array_map(function ($line) use ($posts, $meta, $p2p) {
        $pid = (int) $line['product_id'];
        $vid = (int) ($line['variation_id'] ?? 0);
        $target = $vid ?: $pid;
        $known = ($posts[$pid]->post_type ?? '') === 'product' && !isset($p2p[$pid])
            && (!$vid || (int) ($posts[$vid]->post_parent ?? 0) === $pid);
        $m = $meta[$target] ?? [];
        // A variation without its own count can use its product's count.
        $counted = ($m['_manage_stock'] ?? '') === 'yes' ? $m : (($meta[$pid]['_manage_stock'] ?? '') === 'yes' ? $meta[$pid] : null);
        $max = $counted && ($counted['_backorders'] ?? 'no') === 'no' ? max(0, (int) ($counted['_stock'] ?? 0)) : null;
        $price = preg_match('/^\d/', $m['_price'] ?? '') ? (float) $m['_price'] : null; // (float): one price is stored as "2000-1869"; WooCommerce charges 2000

        return [
            'price' => $price,
            'available' => $known && $price !== null && ($m['_stock_status'] ?? '') !== 'outofstock' && $max !== 0,
            'max' => $max,
        ];
    }, array_values($lines))]));
})->middleware('throttle:cart-check');

Route::options('/api/checkout', function () use ($checkoutCors) {
    return $checkoutCors(response()->json([], 204));
});

Route::post('/api/checkout', function (Request $request) use ($checkoutCors, $amnahiAuthUser) {
    $validated = $request->validate([
        'customer.name' => ['required', 'string', 'max:150'],
        'customer.email' => ['required', 'email', 'max:150'],
        'customer.phone' => ['required', 'string', 'max:30', function ($attribute, $value, $fail) {
            if (styCheckoutPhone((string) $value) === null) {
                $fail(apiRequestLang(request()) === 'en'
                    ? 'Enter a valid mobile number, like 01012345678.'
                    : 'اكتبي رقم موبايل صحيح، زي 01012345678.');
            }
        }],
        'customer.address_1' => ['required', 'string', 'max:255'],
        'customer.city' => ['required', 'string', 'max:100'],
        // WooCommerce governorate code; decides the shipping fee. Optional only for app versions that don't send it yet.
        'customer.state' => ['nullable', 'string', 'regex:/^EG[A-Z]{1,4}$/'],
        'customer.country' => ['nullable', 'string', 'max:2'],
        'items' => ['required', 'array', 'min:1'],
        'items.*.product_id' => ['required', 'integer', 'min:1'],
        'items.*.variation_id' => ['nullable', 'integer', 'min:1'],
        'items.*.quantity' => ['required', 'integer', 'min:1', 'max:20'],
        'items.*.measurements' => ['nullable', 'array'],
        // "96 cm", "38 in", or a size name. A leading number must be a possible body measurement.
        'items.*.measurements.*' => ['nullable', function ($attribute, $value, $fail) {
            if (!is_scalar($value) || mb_strlen((string) $value) > 100) {
                $fail('Invalid measurement.');
            } elseif (preg_match('/^\s*([-−]?)\s*(\d+(?:\.\d+)?)/u', (string) $value, $m) && ($m[1] !== '' || (float) $m[2] > 250)) {
                $fail(apiRequestLang(request()) === 'en'
                    ? 'One of the measurements is not valid. Remove the dress from the cart and add it again with the right measurements.'
                    : 'في مقاس مش صحيح. شيلي الفستان من السلة وضيفيه تاني بالمقاسات الصحيحة.');
            }
        }],
        // The price she was shown: the order is refused if it has changed since. App versions that don't send it still work.
        'items.*.price' => ['nullable', 'numeric', 'min:0'],
        'items.*.custom_size' => ['nullable', 'boolean'],
        'items.*.notes' => ['nullable', 'string', 'max:500'],
    ]);

    $bridgeUrl = rtrim((string) config('styliiiish.commerce.wc_api_url'), '/') . '/wc-order-bridge.php';
    $bridgeSecret = (string) config('styliiiish.commerce.order_bridge_secret');

    if ($bridgeUrl === '/wc-order-bridge.php' || $bridgeSecret === '') {
        return $checkoutCors(response()->json([
            'message' => 'Checkout is not configured on this server yet.',
        ], 500));
    }

    // Signed in? File the order under her account (shows in "My orders", and invoices can be tied to it).
    // A missing/expired token is not an error: the order just stays a guest order.
    $payload = $validated;
    $payload['customer']['phone'] = styCheckoutPhone((string) $validated['customer']['phone']);
    $payload['lang'] = apiRequestLang($request);
    $signedIn = $amnahiAuthUser($request);
    if ($signedIn) {
        $payload['customer_id'] = (int) $signedIn->ID;
    }

    // The currency she was shown prices in (display only; payment is always EGP). The rate comes from
    // our own cached rates, never from the browser, so the order/invoice records what she actually saw.
    $displayCurrency = strtoupper(trim((string) $request->input('display_currency', '')));
    $fx = Cache::get('fx-rates-egp') ?: Cache::get('fx-rates-egp-last');
    if (preg_match('/^[A-Z]{3}$/', $displayCurrency) && $displayCurrency !== 'EGP' && isset($fx['rates'][$displayCurrency])) {
        $payload['display_currency'] = $displayCurrency;
        $payload['display_rate'] = (float) $fx['rates'][$displayCurrency];
        $payload['display_rate_time'] = (int) ($fx['updated'] ?? time());
    }

    $response = Http::withHeaders(['X-Bridge-Secret' => $bridgeSecret])
        ->timeout(15)
        ->post($bridgeUrl, $payload);

    if (!$response->successful()) {
        return $checkoutCors(response()->json([
            'message' => $response->json('error') ?? 'Could not create the order.',
        ], $response->status() ?: 502));
    }

    $order = $response->json();

    try {
        waSendLater($validated['customer']['phone'], 'styliiiish_order_placed', [
            $validated['customer']['name'], $order['order_id'] ?? '', $order['total'] ?? '', $order['pay_url'] ?? '',
        ], apiRequestLang($request));
    } catch (Throwable $e) {
        report($e);
    }

    return $checkoutCors(response()->json([
        'order_id' => $order['order_id'] ?? null,
        'order_key' => $order['order_key'] ?? null,
        'total' => $order['total'] ?? null,
        'currency' => $order['currency'] ?? null,
        'pay_url' => $order['pay_url'] ?? null,
    ]));
})->middleware('throttle:checkout');
