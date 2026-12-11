<?php

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Cache;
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
RateLimiter::for('checkout', fn (Request $r) => [
    Limit::perMinute(5)->by('checkout-ip|' . $r->ip()),
    Limit::perHour(20)->by('checkout-ip-h|' . $r->ip()),
    Limit::perHour(6)->by('checkout-phone|' . preg_replace('/\D+/', '', (string) $r->input('customer.phone'))),
]);

Route::options('/api/checkout', function () use ($checkoutCors) {
    return $checkoutCors(response()->json([], 204));
});

Route::post('/api/checkout', function (Request $request) use ($checkoutCors, $amnahiAuthUser) {
    $validated = $request->validate([
        'customer.name' => ['required', 'string', 'max:150'],
        'customer.email' => ['required', 'email', 'max:150'],
        'customer.phone' => ['required', 'string', 'max:30'],
        'customer.address_1' => ['required', 'string', 'max:255'],
        'customer.city' => ['required', 'string', 'max:100'],
        'customer.country' => ['nullable', 'string', 'max:2'],
        'items' => ['required', 'array', 'min:1'],
        'items.*.product_id' => ['required', 'integer', 'min:1'],
        'items.*.variation_id' => ['nullable', 'integer', 'min:1'],
        'items.*.quantity' => ['required', 'integer', 'min:1', 'max:20'],
        'items.*.measurements' => ['nullable', 'array'],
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
