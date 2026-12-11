<?php

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;

require_once __DIR__ . '/amnahi_helpers.php';

/*
|--------------------------------------------------------------------------
| امنحي — peer-to-peer marketplace: auth, listings, chat
|--------------------------------------------------------------------------
|
| Sellers/buyers here are real WordPress users (wp_users/wp_usermeta), and
| listings are real WooCommerce products (wp_posts/wp_postmeta) tagged with
| their own dedicated product_cat term (slug 'amnahi', name 'حكايات امنحي')
| — deliberately separate from the brand's own 'used-dress' catalog category,
| so peer listings never leak into the main store (see the exclusion in the
| /api/products routes in web.php). The owner-dashboard's vendor moderation
| screen will still pick these up once WordPress itself is reachable (see
| config('styliiiish.amnahi')), same as any other product category.
|
| Chat lives in new Laravel-native tables (chat_conversations/chat_messages)
| since it isn't a WP/Woo concept. Auth is a signed, stateless bearer token
| (Crypt::encryptString) rather than WP's cookie/nonce session, because this
| API is consumed by a decoupled React app with no shared session store.
*/

$amnahiCors = function ($response) {
    return $response
        ->header('Access-Control-Allow-Origin', styCorsOrigin())
        ->header('Vary', 'Origin')
        ->header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        ->header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
};

$amnahiResolveImage = function (?string $guid, ?string $attachedFile, string $wpBaseUrl): ?string {
    // Prefer the real file path: attachments added through wp-admin carry an
    // attachment-page URL as their guid, which isn't an image.
    $file = ltrim(trim((string) $attachedFile), '/');
    if ($file !== '') {
        return $wpBaseUrl . '/wp-content/uploads/' . $file;
    }

    $guid = trim((string) $guid);
    if ($guid !== '') {
        return preg_replace('#^https?://[^/]+#i', $wpBaseUrl, $guid);
    }

    return null;
};

$amnahiWpBaseUrl = fn (Request $request) => rtrim(
    (string) (config('styliiiish.wp_public_url') ?: $request->getSchemeAndHttpHost()),
    '/'
);

$amnahiIssueToken = function (int $userId): string {
    // 'fp' ties the token to the current password, so changing/resetting the
    // password signs out every session that was opened with an older one.
    $fp = amnahiPasswordFingerprint((string) DB::table('wp_users')->where('ID', $userId)->value('user_pass'));

    // 'jti' names this one session so logout can revoke it on the server (see /api/auth/logout).
    return Crypt::encryptString(json_encode(['uid' => $userId, 'fp' => $fp, 'jti' => Str::random(24), 'exp' => now()->addDays(14)->timestamp]));
};

$amnahiAuthUser = function (Request $request) {
    $header = (string) $request->header('Authorization', '');
    if (!str_starts_with($header, 'Bearer ')) {
        return null;
    }

    try {
        $payload = json_decode(Crypt::decryptString(substr($header, 7)), true);
    } catch (\Throwable $e) {
        return null;
    }

    // Purpose-bound tokens (e.g. password reset) are not login tokens.
    if (!is_array($payload) || isset($payload['k']) || (int) ($payload['exp'] ?? 0) < time()) {
        return null;
    }

    $userId = (int) ($payload['uid'] ?? 0);
    if ($userId <= 0) {
        return null;
    }
    // Logged out on the server.
    if (!empty($payload['jti']) && Cache::has('revoked-token|' . $payload['jti'])) {
        return null;
    }

    $user = DB::table('wp_users')->where('ID', $userId)->first();
    if ($user && isset($payload['fp']) && !hash_equals((string) $payload['fp'], amnahiPasswordFingerprint($user->user_pass))) {
        return null;
    }

    return $user;
};


// A product counts as an امنحي listing if the site flagged it on upload OR a
// moderator filed it under the 'amnahi' category in wp-admin (those have no flag).
$amnahiScope = function ($q) {
    $q->whereExists(fn ($s) => $s->select(DB::raw(1))->from('wp_postmeta as flag')
            ->whereColumn('flag.post_id', 'p.ID')->where('flag.meta_key', '_styliiiish_amnahi_listing'))
      ->orWhereExists(fn ($s) => $s->select(DB::raw(1))->from('wp_term_relationships as am_tr')
            ->join('wp_term_taxonomy as am_tt', 'am_tt.term_taxonomy_id', '=', 'am_tr.term_taxonomy_id')
            ->join('wp_terms as am_t', 'am_t.term_id', '=', 'am_tt.term_id')
            ->whereColumn('am_tr.object_id', 'p.ID')->where('am_tt.taxonomy', 'product_cat')->where('am_t.slug', 'amnahi'));
};
// Every endpoint gets its OWN counter. (Numeric "throttle:5,1" middleware keeps a
// single counter per IP shared by every route that uses it, so e.g. submitting a
// review could lock the same visitor out of logging in.)
$amnahiLimit = function (string $configKey, string $default): array {
    [$max, $minutes] = array_map('intval', array_pad(explode(',', (string) config($configKey, $default)), 2, 1));

    return [max(1, $max), max(1, $minutes)];
};
RateLimiter::for('amnahi', function (Request $r) use ($amnahiLimit) {
    [$max, $minutes] = $amnahiLimit('styliiiish.throttle.amnahi', '30,1');

    return Limit::perMinutes($minutes, $max)->by('amnahi|' . ($r->route()?->uri() ?? $r->path()) . '|' . $r->ip());
});
RateLimiter::for('amnahi-chat', fn (Request $r) => Limit::perMinute(60)->by('amnahi-chat|' . $r->ip()));
RateLimiter::for('amnahi-forgot', fn (Request $r) => [
    Limit::perMinute(5)->by('forgot-ip|' . $r->ip()),
    Limit::perHour(5)->by('forgot-mail|' . strtolower((string) $r->input('email'))),
]);
RateLimiter::for('amnahi-account', fn (Request $r) => Limit::perMinute(10)->by('account|' . $r->ip()));
RateLimiter::for('amnahi-reset', fn (Request $r) => [
    Limit::perMinute(10)->by('reset-ip|' . $r->ip()),
    Limit::perHour(20)->by('reset-mail|' . strtolower((string) $r->input('email'))),
]);
RateLimiter::for('reviews', function (Request $r) use ($amnahiLimit) {
    [$max, $minutes] = $amnahiLimit('styliiiish.throttle.testimonial', '5,60');

    return Limit::perMinutes($minutes, $max)->by('reviews|' . $r->ip());
});


/*
|--------------------------------------------------------------------------
| Auth
|--------------------------------------------------------------------------
*/

Route::post('/api/auth/register', function (Request $request) use ($amnahiCors, $amnahiIssueToken) {
    $data = $request->validate([
        'name' => 'required|string|max:100',
        'email' => 'required|email|max:100',
        'password' => 'required|string|min:8|max:100',
        'phone' => 'nullable|string|max:30',
    ]);

    if (DB::table('wp_users')->where('user_email', $data['email'])->exists()) {
        return $amnahiCors(response()->json(['message' => 'البريد الإلكتروني مسجل بالفعل'], 422));
    }

    $now = now();
    $login = (Str::slug($data['name']) ?: 'user') . '-' . Str::lower(Str::random(5));

    $userId = DB::table('wp_users')->insertGetId([
        'user_login' => $login,
        'user_pass' => amnahiHashPassword($data['password']),
        'user_nicename' => Str::slug($data['name']) ?: $login,
        'user_email' => $data['email'],
        'user_url' => '',
        'user_registered' => $now,
        'user_activation_key' => '',
        'user_status' => 0,
        'display_name' => $data['name'],
    ]);

    DB::table('wp_usermeta')->insert([
        ['user_id' => $userId, 'meta_key' => 'nickname', 'meta_value' => $data['name']],
        ['user_id' => $userId, 'meta_key' => 'first_name', 'meta_value' => $data['name']],
        ['user_id' => $userId, 'meta_key' => 'wp_capabilities', 'meta_value' => serialize(['subscriber' => true])],
        ['user_id' => $userId, 'meta_key' => 'wp_user_level', 'meta_value' => '0'],
        ['user_id' => $userId, 'meta_key' => 'styliiiish_phone', 'meta_value' => (string) ($data['phone'] ?? '')],
        ['user_id' => $userId, 'meta_key' => 'styliiiish_lang', 'meta_value' => apiRequestLang($request)],
        ['user_id' => $userId, 'meta_key' => 'styliiiish_email_verified', 'meta_value' => '0'],
    ]);

    try {
        amnahiMailVerifyEmail(DB::table('wp_users')->where('ID', $userId)->first());
    } catch (\Throwable $e) {
        report($e);
    }

    waSendLater($data['phone'] ?? null, 'styliiiish_welcome', [$data['name']], apiRequestLang($request), $userId);

    return $amnahiCors(response()->json([
        'token' => $amnahiIssueToken($userId),
        'user' => ['id' => $userId, 'name' => $data['name'], 'email' => $data['email'], 'email_verified' => false],
    ], 201));
})->middleware('throttle:amnahi');

Route::post('/api/auth/login', function (Request $request) use ($amnahiCors, $amnahiIssueToken) {
    $data = $request->validate([
        'email' => 'required|email',
        'password' => 'required|string',
    ]);

    // Brute-force guard: only FAILED attempts count. 8 wrong passwords for one email (or 30 from
    // one IP) in 15 minutes locks further tries for the rest of that window; a success clears the email's count.
    $failKeyMail = 'login-fail-mail|' . sha1(strtolower(trim($data['email'])));
    $failKeyIp = 'login-fail-ip|' . $request->ip();
    if (RateLimiter::tooManyAttempts($failKeyMail, 8) || RateLimiter::tooManyAttempts($failKeyIp, 30)) {
        $wait = max(RateLimiter::availableIn($failKeyMail), RateLimiter::availableIn($failKeyIp));
        $minutes = max(1, (int) ceil($wait / 60));
        $msg = apiRequestLang($request) === 'en'
            ? "Too many wrong attempts. Try again in {$minutes} minute(s) or reset your password."
            : "محاولات غلط كتير. جرّبي تاني بعد {$minutes} دقيقة أو غيّري كلمة السر.";

        return $amnahiCors(response()->json(['message' => $msg], 429)->header('Retry-After', (string) $wait));
    }

    $user = DB::table('wp_users')->where('user_email', $data['email'])->first();
    if (!$user || !amnahiCheckPassword($data['password'], (string) $user->user_pass)) {
        RateLimiter::hit($failKeyMail, 900);
        RateLimiter::hit($failKeyIp, 900);

        return $amnahiCors(response()->json(['message' => 'بيانات الدخول غير صحيحة'], 401));
    }
    RateLimiter::clear($failKeyMail);

    return $amnahiCors(response()->json([
        'token' => $amnahiIssueToken((int) $user->ID),
        'user' => ['id' => (int) $user->ID, 'name' => $user->display_name, 'email' => $user->user_email, 'email_verified' => amnahiEmailVerified((int) $user->ID)],
        // Passwords are stored hashed, so this is the only moment we can see the length: older accounts
        // with a password shorter than today's 8-character minimum get asked (not forced) to change it.
        'password_weak' => mb_strlen($data['password']) < 8,
    ]));
})->middleware('throttle:amnahi');

Route::get('/api/auth/me', function (Request $request) use ($amnahiCors, $amnahiAuthUser) {
    $user = $amnahiAuthUser($request);
    if (!$user) {
        return $amnahiCors(response()->json(['message' => 'Unauthorized'], 401));
    }

    return $amnahiCors(response()->json([
        'user' => ['id' => (int) $user->ID, 'name' => $user->display_name, 'email' => $user->user_email, 'email_verified' => amnahiEmailVerified((int) $user->ID)],
    ]));
});

// Ends THIS session on the server too (not just on the device): the token stops working everywhere.
Route::post('/api/auth/logout', function (Request $request) use ($amnahiCors) {
    $header = (string) $request->header('Authorization', '');
    if (str_starts_with($header, 'Bearer ')) {
        try {
            $payload = json_decode(Crypt::decryptString(substr($header, 7)), true);
            if (is_array($payload) && !empty($payload['jti']) && (int) ($payload['exp'] ?? 0) > time()) {
                Cache::put('revoked-token|' . $payload['jti'], 1, (int) $payload['exp'] - time() + 60);
            }
        } catch (\Throwable $e) {
            // Already invalid — nothing to revoke.
        }
    }

    return $amnahiCors(response()->json(['message' => 'ok']));
})->middleware('throttle:amnahi');

// Sign-up confirmation: she clicked the link emailed at registration.
Route::post('/api/auth/verify-email', function (Request $request) use ($amnahiCors) {
    $data = $request->validate(['token' => 'required|string|max:2000']);
    $user = amnahiResolveVerifyEmailToken($data['token']);
    if (!$user) {
        return $amnahiCors(response()->json(['message' => 'الرابط ده منتهي أو مش صحيح، اطلبي رابط جديد من حسابك'], 422));
    }
    amnahiMarkEmailVerified((int) $user->ID);

    return $amnahiCors(response()->json([
        'user' => ['id' => (int) $user->ID, 'name' => $user->display_name, 'email' => $user->user_email, 'email_verified' => true],
    ]));
})->middleware('throttle:amnahi-account');

Route::post('/api/auth/resend-verification', function (Request $request) use ($amnahiCors, $amnahiAuthUser) {
    $user = $amnahiAuthUser($request);
    if (!$user) {
        return $amnahiCors(response()->json(['message' => 'سجّلي دخولك الأول'], 401));
    }
    if (!amnahiEmailVerified((int) $user->ID)) {
        amnahiMailVerifyEmail($user);
    }

    return $amnahiCors(response()->json(['message' => 'ok']));
})->middleware('throttle:amnahi-forgot');

// Always answers the same way, so it can't be used to discover which emails have accounts.
Route::post('/api/auth/forgot-password', function (Request $request) use ($amnahiCors) {
    $data = $request->validate(['email' => 'required|email|max:100']);

    $user = DB::table('wp_users')->where('user_email', $data['email'])->first();
    if ($user) {
        amnahiMailPasswordOtp($user, amnahiIssueOtp($data['email']));
    }

    return $amnahiCors(response()->json(['message' => 'ok']));
})->middleware('throttle:amnahi-forgot');

Route::post('/api/auth/reset-password', function (Request $request) use ($amnahiCors, $amnahiIssueToken) {
    $data = $request->validate([
        'email' => 'required|email|max:100',
        'code' => 'required|digits:6',
        'password' => 'required|string|min:8|max:100',
    ]);

    $user = DB::table('wp_users')->where('user_email', $data['email'])->first();
    if (!$user || !amnahiCheckOtp($data['email'], $data['code'])) {
        return $amnahiCors(response()->json(['message' => 'الكود غلط أو منتهي، اطلبي كود جديد'], 422));
    }

    DB::table('wp_users')->where('ID', $user->ID)->update([
        'user_pass' => amnahiHashPassword($data['password']),
        'user_activation_key' => '',
    ]);
    amnahiMailSecurityNotice((string) $user->user_email, 'كلمة المرور بتاعة حسابك على Styliiiish اتغيّرت دلوقتي.');
    amnahiMarkEmailVerified((int) $user->ID); // the emailed code proves she owns the inbox

    return $amnahiCors(response()->json([
        'token' => $amnahiIssueToken((int) $user->ID),
        'user' => ['id' => (int) $user->ID, 'name' => $user->display_name, 'email' => $user->user_email, 'email_verified' => true],
    ]));
})->middleware('throttle:amnahi-reset');

/*
|--------------------------------------------------------------------------
| Account (logged-in): change password / change email
|--------------------------------------------------------------------------
*/

Route::post('/api/account/password', function (Request $request) use ($amnahiCors, $amnahiAuthUser, $amnahiIssueToken) {
    $user = $amnahiAuthUser($request);
    if (!$user) {
        return $amnahiCors(response()->json(['message' => 'سجّلي دخولك الأول'], 401));
    }

    $data = $request->validate([
        'current_password' => 'required|string',
        'new_password' => 'required|string|min:8|max:100',
    ]);

    if (!amnahiCheckPassword($data['current_password'], (string) $user->user_pass)) {
        return $amnahiCors(response()->json(['message' => 'كلمة المرور الحالية غلط'], 422));
    }

    DB::table('wp_users')->where('ID', $user->ID)->update(['user_pass' => amnahiHashPassword($data['new_password'])]);
    amnahiMailSecurityNotice((string) $user->user_email, 'كلمة المرور بتاعة حسابك على Styliiiish اتغيّرت دلوقتي.');

    // The old session token is now invalid (password fingerprint changed) — hand back a fresh one.
    return $amnahiCors(response()->json([
        'token' => $amnahiIssueToken((int) $user->ID),
        'user' => ['id' => (int) $user->ID, 'name' => $user->display_name, 'email' => $user->user_email],
    ]));
})->middleware('throttle:amnahi-account');

// Step 1: ask to change. Nothing changes yet — a confirmation link goes to the NEW address.
Route::post('/api/account/email', function (Request $request) use ($amnahiCors, $amnahiAuthUser) {
    $user = $amnahiAuthUser($request);
    if (!$user) {
        return $amnahiCors(response()->json(['message' => 'سجّلي دخولك الأول'], 401));
    }

    $data = $request->validate([
        'new_email' => 'required|email|max:100',
        'current_password' => 'required|string',
    ]);

    if (!amnahiCheckPassword($data['current_password'], (string) $user->user_pass)) {
        return $amnahiCors(response()->json(['message' => 'كلمة المرور الحالية غلط'], 422));
    }
    if (strcasecmp($data['new_email'], (string) $user->user_email) === 0) {
        return $amnahiCors(response()->json(['message' => 'ده نفس إيميلك الحالي'], 422));
    }
    if (DB::table('wp_users')->where('user_email', $data['new_email'])->where('ID', '!=', $user->ID)->exists()) {
        return $amnahiCors(response()->json(['message' => 'الإيميل ده مسجّل عند حساب تاني'], 422));
    }

    amnahiMailEmailChangeConfirm($user, $data['new_email'], amnahiEmailChangeToken($user, $data['new_email']));

    return $amnahiCors(response()->json(['message' => 'ok']));
})->middleware('throttle:amnahi-account');

// Step 2: she clicked the link in the new inbox.
Route::post('/api/account/email/confirm', function (Request $request) use ($amnahiCors) {
    $data = $request->validate(['token' => 'required|string|max:2000']);

    $resolved = amnahiResolveEmailChangeToken($data['token']);
    if (!$resolved) {
        return $amnahiCors(response()->json(['message' => 'الرابط ده منتهي أو اتستخدم قبل كده، اطلبي تغيير الإيميل تاني'], 422));
    }
    [$user, $newEmail] = $resolved;

    // Already applied (link clicked twice) — treat as used up.
    if (strcasecmp((string) $user->user_email, $newEmail) === 0) {
        return $amnahiCors(response()->json(['message' => 'الرابط ده اتستخدم قبل كده'], 422));
    }

    if (DB::table('wp_users')->where('user_email', $newEmail)->where('ID', '!=', $user->ID)->exists()) {
        return $amnahiCors(response()->json(['message' => 'الإيميل ده اتسجّل عند حساب تاني في الوقت ده'], 422));
    }

    $oldEmail = (string) $user->user_email;
    DB::table('wp_users')->where('ID', $user->ID)->update(['user_email' => $newEmail]);
    amnahiMarkEmailVerified((int) $user->ID); // the link reached the new inbox
    amnahiMailSecurityNotice($oldEmail, 'إيميل حسابك على Styliiiish اتغيّر لـ ' . $newEmail . '.');

    return $amnahiCors(response()->json([
        'user' => ['id' => (int) $user->ID, 'name' => $user->display_name, 'email' => $newEmail],
    ]));
})->middleware('throttle:amnahi-account');

/*
|--------------------------------------------------------------------------
| Listings
|--------------------------------------------------------------------------
*/

Route::post('/api/amnahi/listings', function (Request $request) use ($amnahiCors, $amnahiAuthUser, $amnahiWpBaseUrl) {
    $user = $amnahiAuthUser($request);
    if (!$user) {
        return $amnahiCors(response()->json(['message' => 'سجّلي دخولك الأول'], 401));
    }
    if (!amnahiEmailVerified((int) $user->ID)) {
        return $amnahiCors(response()->json(['message' => 'أكّدي إيميلك الأول من الرابط اللي وصلك، أو اطلبي رابط جديد من حسابك', 'code' => 'email_unverified'], 403));
    }

    $maxImages = (int) config('styliiiish.amnahi.max_images', 2);
    $maxKb = (int) config('styliiiish.amnahi.max_image_kb', 5120);

    $data = $request->validate([
        'title' => 'required|string|max:150',
        'description' => 'nullable|string|max:2000',
        'price' => 'required|numeric|min:0',
        'dress_type' => 'nullable|string|max:100',
        'images' => 'required|array|min:1|max:' . $maxImages,
        'images.*' => 'required|image|mimes:jpg,jpeg,png,webp|max:' . $maxKb,
    ]);

    $wpBaseUrl = $amnahiWpBaseUrl($request);
    $wpRoot = dirname(base_path());
    $now = now();
    $autoPublish = (bool) config('styliiiish.amnahi.auto_publish', true);

    $productId = DB::table('wp_posts')->insertGetId([
        'post_author' => $user->ID,
        'post_date' => $now,
        'post_date_gmt' => $now->copy()->utc(),
        'post_content' => (string) ($data['description'] ?? ''),
        'post_title' => $data['title'],
        'post_excerpt' => Str::limit((string) ($data['description'] ?? ''), 150, ''),
        'post_status' => $autoPublish ? 'publish' : 'pending',
        'comment_status' => 'open',
        'ping_status' => 'closed',
        'post_password' => '',
        'post_name' => 'amnahi-' . Str::lower(Str::random(10)),
        'to_ping' => '',
        'pinged' => '',
        'post_modified' => $now,
        'post_modified_gmt' => $now->copy()->utc(),
        'post_content_filtered' => '',
        'post_parent' => 0,
        'guid' => '',
        'menu_order' => 0,
        'post_type' => 'product',
        'post_mime_type' => '',
        'comment_count' => 0,
    ]);

    DB::table('wp_posts')->where('ID', $productId)->update([
        'guid' => $wpBaseUrl . '/?post_type=product&p=' . $productId,
    ]);

    $priceValue = number_format((float) $data['price'], 2, '.', '');
    DB::table('wp_postmeta')->insert([
        ['post_id' => $productId, 'meta_key' => '_regular_price', 'meta_value' => $priceValue],
        ['post_id' => $productId, 'meta_key' => '_price', 'meta_value' => $priceValue],
        ['post_id' => $productId, 'meta_key' => '_sku', 'meta_value' => 'AMNAHI-' . $productId],
        ['post_id' => $productId, 'meta_key' => '_manage_stock', 'meta_value' => 'no'],
        ['post_id' => $productId, 'meta_key' => '_stock_status', 'meta_value' => 'instock'],
        ['post_id' => $productId, 'meta_key' => '_virtual', 'meta_value' => 'no'],
        ['post_id' => $productId, 'meta_key' => '_downloadable', 'meta_value' => 'no'],
        ['post_id' => $productId, 'meta_key' => '_styliiiish_amnahi_listing', 'meta_value' => '1'],
        ['post_id' => $productId, 'meta_key' => '_styliiiish_amnahi_seller_id', 'meta_value' => (string) $user->ID],
        ['post_id' => $productId, 'meta_key' => '_styliiiish_amnahi_dress_type', 'meta_value' => (string) ($data['dress_type'] ?? '')],
    ]);

    $catTermTaxonomyId = DB::table('wp_term_taxonomy as tt')
        ->join('wp_terms as t', 't.term_id', '=', 'tt.term_id')
        ->where('tt.taxonomy', 'product_cat')
        ->where('t.slug', 'amnahi')
        ->value('tt.term_taxonomy_id');

    $typeTermTaxonomyId = DB::table('wp_term_taxonomy as tt')
        ->join('wp_terms as t', 't.term_id', '=', 'tt.term_id')
        ->where('tt.taxonomy', 'product_type')
        ->where('t.slug', 'simple')
        ->value('tt.term_taxonomy_id');

    foreach (array_filter([$catTermTaxonomyId, $typeTermTaxonomyId]) as $ttId) {
        DB::table('wp_term_relationships')->insertOrIgnore([
            'object_id' => $productId,
            'term_taxonomy_id' => $ttId,
            'term_order' => 0,
        ]);
        DB::table('wp_term_taxonomy')->where('term_taxonomy_id', $ttId)->increment('count');
    }

    $attachmentIds = [];
    foreach ($request->file('images') ?? [] as $file) {
        $year = $now->format('Y');
        $month = $now->format('m');
        $dir = $wpRoot . "/wp-content/uploads/{$year}/{$month}";
        if (!is_dir($dir)) {
            mkdir($dir, 0755, true);
        }

        // Trust the detected type, not the client's filename (shared photos can arrive as ".tmp").
        $ext = strtolower($file->guessExtension() ?: $file->getClientOriginalExtension() ?: 'jpg');
        $baseName = Str::slug(pathinfo($file->getClientOriginalName(), PATHINFO_FILENAME)) ?: 'amnahi';
        $filename = $baseName . '-' . Str::lower(Str::random(6)) . '.' . $ext;
        $mimeType = $file->getMimeType() ?: 'image/jpeg';
        $file->move($dir, $filename);
        $destination = $dir . '/' . $filename;

        [$width, $height] = @getimagesize($destination) ?: [0, 0];
        $relativePath = "{$year}/{$month}/{$filename}";
        $attachmentGuid = $wpBaseUrl . '/wp-content/uploads/' . $relativePath;

        $attachmentId = DB::table('wp_posts')->insertGetId([
            'post_author' => $user->ID,
            'post_date' => $now,
            'post_date_gmt' => $now->copy()->utc(),
            'post_content' => '',
            'post_title' => $baseName,
            'post_excerpt' => '',
            'post_status' => 'inherit',
            'comment_status' => 'closed',
            'ping_status' => 'closed',
            'post_password' => '',
            'post_name' => $baseName . '-' . Str::lower(Str::random(6)),
            'to_ping' => '',
            'pinged' => '',
            'post_modified' => $now,
            'post_modified_gmt' => $now->copy()->utc(),
            'post_content_filtered' => '',
            'post_parent' => $productId,
            'guid' => $attachmentGuid,
            'menu_order' => 0,
            'post_type' => 'attachment',
            'post_mime_type' => $mimeType,
            'comment_count' => 0,
        ]);

        DB::table('wp_postmeta')->insert([
            ['post_id' => $attachmentId, 'meta_key' => '_wp_attached_file', 'meta_value' => $relativePath],
            ['post_id' => $attachmentId, 'meta_key' => '_wp_attachment_metadata', 'meta_value' => serialize([
                'width' => $width, 'height' => $height, 'file' => $relativePath, 'sizes' => [],
            ])],
        ]);

        $attachmentIds[] = $attachmentId;
    }

    if (!empty($attachmentIds)) {
        DB::table('wp_postmeta')->insert([
            'post_id' => $productId, 'meta_key' => '_thumbnail_id', 'meta_value' => (string) $attachmentIds[0],
        ]);
        if (count($attachmentIds) > 1) {
            DB::table('wp_postmeta')->insert([
                'post_id' => $productId,
                'meta_key' => '_product_image_gallery',
                'meta_value' => implode(',', array_slice($attachmentIds, 1)),
            ]);
        }
    }

    // Tell the seller what happens next. When moderation is on, the "it's live"
    // email is sent later by the wp-admin publish hook (mu-plugin).
    if ($autoPublish) {
        DB::table('wp_postmeta')->insert(['post_id' => $productId, 'meta_key' => '_styliiiish_amnahi_live_mailed', 'meta_value' => '1']);
        amnahiMailListingLive((int) $user->ID, (int) $productId, (string) $data['title']);
        waNotifyUser((int) $user->ID, 'styliiiish_listing_live', [$user->display_name, $data['title'], amnahiSiteUrl('/amnahi/' . $productId)]);
    } else {
        amnahiMailListingReceived((int) $user->ID, (int) $productId, (string) $data['title']);
        waNotifyUser((int) $user->ID, 'styliiiish_listing_received', [$user->display_name, $data['title']]);
    }

    return $amnahiCors(response()->json([
        'data' => ['id' => $productId, 'status' => $autoPublish ? 'publish' : 'pending'],
    ], 201));
})->middleware('throttle:amnahi');

Route::get('/api/amnahi/listings', function (Request $request) use ($amnahiScope, $amnahiCors, $amnahiResolveImage, $amnahiWpBaseUrl) {
    $wpBaseUrl = $amnahiWpBaseUrl($request);
    [$page, $perPage, $offset] = apiPageParams($request, 30, 60);

    $base = DB::table('wp_posts as p')
        ->where($amnahiScope)
        ->leftJoin('wp_postmeta as price', fn ($j) => $j->on('p.ID', '=', 'price.post_id')->where('price.meta_key', '_price')->whereRaw('price.meta_id = (select min(m_price.meta_id) from wp_postmeta m_price where m_price.post_id = p.ID and m_price.meta_key = "_price")'))
        ->leftJoin('wp_postmeta as thumb', fn ($j) => $j->on('p.ID', '=', 'thumb.post_id')->where('thumb.meta_key', '_thumbnail_id'))
        ->leftJoin('wp_posts as img', 'thumb.meta_value', '=', 'img.ID')
        ->leftJoin('wp_postmeta as img_file', fn ($j) => $j->on('img.ID', '=', 'img_file.post_id')->where('img_file.meta_key', '_wp_attached_file'))
        ->leftJoin('wp_postmeta as img_meta', fn ($j) => $j->on('img.ID', '=', 'img_meta.post_id')->where('img_meta.meta_key', '_wp_attachment_metadata'))
        ->leftJoin('wp_users as u', 'u.ID', '=', 'p.post_author')
        ->where('p.post_type', 'product')
        ->where('p.post_status', 'publish');

    $total = (clone $base)->distinct()->count('p.ID');

    $rows = $base
        ->orderBy('p.post_date', 'desc')
        ->orderBy('p.ID', 'desc')
        ->offset($offset)
        ->limit($perPage)
        ->select(
            'p.ID as id',
            'p.post_title as name',
            'p.post_excerpt as short_description',
            'price.meta_value as price',
            'img.guid as image_guid',
            'img_file.meta_value as image_file',
            'img_meta.meta_value as image_meta',
            'u.display_name as seller_name'
        )
        ->get()
        ->map(fn ($row) => [
            'id' => (int) $row->id,
            'name' => (string) $row->name,
            'short_description' => trim((string) $row->short_description),
            'price' => $row->price !== null ? (float) $row->price : null,
            'image' => $amnahiResolveImage($row->image_guid, $row->image_file, $wpBaseUrl),
            'image_thumb' => apiThumbUrl($row->image_meta, $row->image_file, $wpBaseUrl),
            'seller_name' => (string) $row->seller_name,
        ])
        ->unique('id')
        ->values();

    return $amnahiCors(response()->json(['data' => $rows, 'meta' => apiPageMeta($page, $perPage, $total)]));
});

Route::get('/api/amnahi/mine', function (Request $request) use ($amnahiScope, $amnahiCors, $amnahiAuthUser, $amnahiResolveImage, $amnahiWpBaseUrl) {
    $user = $amnahiAuthUser($request);
    if (!$user) {
        return $amnahiCors(response()->json(['message' => 'Unauthorized'], 401));
    }

    $wpBaseUrl = $amnahiWpBaseUrl($request);

    $rows = DB::table('wp_posts as p')
        ->where($amnahiScope)
        ->leftJoin('wp_postmeta as price', fn ($j) => $j->on('p.ID', '=', 'price.post_id')->where('price.meta_key', '_price')->whereRaw('price.meta_id = (select min(m_price.meta_id) from wp_postmeta m_price where m_price.post_id = p.ID and m_price.meta_key = "_price")'))
        ->leftJoin('wp_postmeta as thumb', fn ($j) => $j->on('p.ID', '=', 'thumb.post_id')->where('thumb.meta_key', '_thumbnail_id'))
        ->leftJoin('wp_posts as img', 'thumb.meta_value', '=', 'img.ID')
        ->leftJoin('wp_postmeta as img_file', fn ($j) => $j->on('img.ID', '=', 'img_file.post_id')->where('img_file.meta_key', '_wp_attached_file'))
        ->where('p.post_author', $user->ID)
        ->where('p.post_type', 'product')
        ->orderBy('p.post_date', 'desc')
        ->select('p.ID as id', 'p.post_title as name', 'p.post_status as status', 'price.meta_value as price', 'img.guid as image_guid', 'img_file.meta_value as image_file')
        ->get()
        ->map(fn ($row) => [
            'id' => (int) $row->id,
            'name' => (string) $row->name,
            'status' => (string) $row->status,
            'price' => $row->price !== null ? (float) $row->price : null,
            'image' => $amnahiResolveImage($row->image_guid, $row->image_file, $wpBaseUrl),
        ])
        ->unique('id')
        ->values();

    return $amnahiCors(response()->json(['data' => $rows]));
});

Route::get('/api/amnahi/listings/{id}', function (Request $request, string $id) use ($amnahiScope, $amnahiCors, $amnahiAuthUser, $amnahiResolveImage, $amnahiWpBaseUrl) {
    $wpBaseUrl = $amnahiWpBaseUrl($request);

    $row = DB::table('wp_posts as p')
        ->where($amnahiScope)
        ->leftJoin('wp_postmeta as price', fn ($j) => $j->on('p.ID', '=', 'price.post_id')->where('price.meta_key', '_price')->whereRaw('price.meta_id = (select min(m_price.meta_id) from wp_postmeta m_price where m_price.post_id = p.ID and m_price.meta_key = "_price")'))
        ->leftJoin('wp_postmeta as dtype', fn ($j) => $j->on('p.ID', '=', 'dtype.post_id')->where('dtype.meta_key', '_styliiiish_amnahi_dress_type'))
        ->leftJoin('wp_postmeta as thumb', fn ($j) => $j->on('p.ID', '=', 'thumb.post_id')->where('thumb.meta_key', '_thumbnail_id'))
        ->leftJoin('wp_posts as img', 'thumb.meta_value', '=', 'img.ID')
        ->leftJoin('wp_postmeta as img_file', fn ($j) => $j->on('img.ID', '=', 'img_file.post_id')->where('img_file.meta_key', '_wp_attached_file'))
        ->leftJoin('wp_postmeta as gallery', fn ($j) => $j->on('p.ID', '=', 'gallery.post_id')->where('gallery.meta_key', '_product_image_gallery'))
        ->leftJoin('wp_users as u', 'u.ID', '=', 'p.post_author')
        ->where('p.ID', $id)
        ->where('p.post_type', 'product')
        ->select(
            'p.ID as id',
            'p.post_author as seller_id',
            'p.post_title as name',
            'p.post_content as description',
            'p.post_status as status',
            'price.meta_value as price',
            'dtype.meta_value as dress_type',
            'img.guid as image_guid',
            'img_file.meta_value as image_file',
            'gallery.meta_value as gallery_ids',
            'u.display_name as seller_name'
        )
        ->first();

    // Unpublished (pending) listings are visible to their own seller only.
    $viewer = $row && $row->status !== 'publish' ? $amnahiAuthUser($request) : null;
    $isOwner = $viewer && (int) $viewer->ID === (int) $row->seller_id;
    if (!$row || ($row->status !== 'publish' && !($isOwner && in_array($row->status, ['pending', 'draft'], true)))) {
        return $amnahiCors(response()->json(['message' => 'الإعلان غير متاح'], 404));
    }

    $galleryImages = [];
    if (!empty($row->gallery_ids)) {
        $ids = array_values(array_filter(array_map('intval', explode(',', $row->gallery_ids))));
        if ($ids) {
            $galleryImages = DB::table('wp_posts as img')
                ->leftJoin('wp_postmeta as img_file', fn ($j) => $j->on('img.ID', '=', 'img_file.post_id')->where('img_file.meta_key', '_wp_attached_file'))
                ->whereIn('img.ID', $ids)
                ->select('img.guid as image_guid', 'img_file.meta_value as image_file')
                ->get()
                ->map(fn ($g) => $amnahiResolveImage($g->image_guid, $g->image_file, $wpBaseUrl))
                ->filter()
                ->values()
                ->all();
        }
    }

    return $amnahiCors(response()->json([
        'data' => [
            'id' => (int) $row->id,
            'status' => (string) $row->status,
            'seller_id' => (int) $row->seller_id,
            'seller_name' => (string) $row->seller_name,
            'name' => (string) $row->name,
            'description' => trim((string) strip_tags((string) $row->description)),
            'price' => $row->price !== null ? (float) $row->price : null,
            'dress_type' => (string) $row->dress_type,
            'image' => $amnahiResolveImage($row->image_guid, $row->image_file, $wpBaseUrl),
            'gallery' => $galleryImages,
        ],
    ]));
});

/*
|--------------------------------------------------------------------------
| Chat
|--------------------------------------------------------------------------
*/

Route::post('/api/amnahi/listings/{id}/interest', function (Request $request, string $id) use ($amnahiCors, $amnahiAuthUser, $amnahiScope) {
    $buyer = $amnahiAuthUser($request);
    if (!$buyer) {
        return $amnahiCors(response()->json(['message' => 'سجّلي دخولك الأول'], 401));
    }
    if (!amnahiEmailVerified((int) $buyer->ID)) {
        return $amnahiCors(response()->json(['message' => 'أكّدي إيميلك الأول من الرابط اللي وصلك، أو اطلبي رابط جديد من حسابك', 'code' => 'email_unverified'], 403));
    }

    // Only a published امنحي listing can open a chat (not any product id typed into the URL).
    $sellerId = DB::table('wp_posts as p')->where($amnahiScope)->where('p.ID', $id)->where('p.post_type', 'product')
        ->where('p.post_status', 'publish')->value('p.post_author');
    if (!$sellerId) {
        return $amnahiCors(response()->json(['message' => 'الإعلان غير موجود'], 404));
    }
    if ((int) $sellerId === (int) $buyer->ID) {
        return $amnahiCors(response()->json(['message' => 'مينفعش تبعتي رسالة لنفسك'], 422));
    }

    $existing = DB::table('chat_conversations')
        ->where('listing_id', $id)
        ->where('buyer_user_id', $buyer->ID)
        ->first();

    if ($existing) {
        return $amnahiCors(response()->json(['data' => ['conversation_id' => $existing->id]]));
    }

    $conversationId = DB::table('chat_conversations')->insertGetId([
        'listing_id' => $id,
        'buyer_user_id' => $buyer->ID,
        'seller_user_id' => $sellerId,
        'created_at' => now(),
        'updated_at' => now(),
    ]);

    try {
        amnahiMailNewMessage((int) $sellerId, (int) $buyer->ID, (int) $id, (int) $conversationId, true);
        mobilePushLater((int) $sellerId, [
            'ar' => ['حد مهتم بفستانك', ($buyer->display_name ?: 'حد') . ' بعتلك رسالة'],
            'en' => ['Someone is interested', ($buyer->display_name ?: 'Someone') . ' sent you a message'],
        ], ['type' => 'chat', 'conversation_id' => $conversationId]);
        waNotifyUser((int) $sellerId, 'styliiiish_listing_interest', [
            DB::table('wp_users')->where('ID', $sellerId)->value('display_name'),
            $buyer->display_name ?: 'حد',
            DB::table('wp_posts')->where('ID', $id)->value('post_title'),
            amnahiSiteUrl('/messages/' . $conversationId),
        ]);
    } catch (\Throwable $e) {
        report($e);
    }

    return $amnahiCors(response()->json(['data' => ['conversation_id' => $conversationId]], 201));
})->middleware('throttle:amnahi');

Route::get('/api/conversations', function (Request $request) use ($amnahiCors, $amnahiAuthUser) {
    $user = $amnahiAuthUser($request);
    if (!$user) {
        return $amnahiCors(response()->json(['message' => 'Unauthorized'], 401));
    }

    [$page, $perPage, $offset] = apiPageParams($request, 30, 100);
    $mine = fn ($q) => $q->where('c.buyer_user_id', $user->ID)->orWhere('c.seller_user_id', $user->ID);
    $total = DB::table('chat_conversations as c')->where($mine)->count();
    $rows = DB::table('chat_conversations as c')
        ->where($mine)
        ->orderBy('c.updated_at', 'desc')
        ->offset($offset)
        ->limit($perPage)
        ->get();

    $data = $rows->map(function ($c) use ($user) {
        $otherId = (int) $c->buyer_user_id === (int) $user->ID ? $c->seller_user_id : $c->buyer_user_id;

        return [
            'id' => (int) $c->id,
            'listing_id' => (int) $c->listing_id,
            'listing_title' => (string) DB::table('wp_posts')->where('ID', $c->listing_id)->value('post_title'),
            'other_user_name' => (string) DB::table('wp_users')->where('ID', $otherId)->value('display_name'),
            'last_message' => DB::table('chat_messages')->where('conversation_id', $c->id)->orderByDesc('id')->value('body'),
            'updated_at' => $c->updated_at,
        ];
    });

    return $amnahiCors(response()->json(['data' => $data, 'meta' => apiPageMeta($page, $perPage, $total)]));
});

Route::get('/api/conversations/{id}/messages', function (Request $request, string $id) use ($amnahiCors, $amnahiAuthUser) {
    $user = $amnahiAuthUser($request);
    if (!$user) {
        return $amnahiCors(response()->json(['message' => 'Unauthorized'], 401));
    }

    $conversation = DB::table('chat_conversations')->where('id', $id)->first();
    if (!$conversation || ((int) $conversation->buyer_user_id !== (int) $user->ID && (int) $conversation->seller_user_id !== (int) $user->ID)) {
        return $amnahiCors(response()->json(['message' => 'غير مسموح'], 403));
    }

    $messages = DB::table('chat_messages')
        ->where('conversation_id', $id)
        ->orderBy('id')
        ->get(['id', 'sender_user_id', 'body', 'created_at']);

    return $amnahiCors(response()->json(['data' => $messages, 'my_id' => (int) $user->ID]));
});

Route::post('/api/conversations/{id}/messages', function (Request $request, string $id) use ($amnahiCors, $amnahiAuthUser) {
    $user = $amnahiAuthUser($request);
    if (!$user) {
        return $amnahiCors(response()->json(['message' => 'Unauthorized'], 401));
    }

    $conversation = DB::table('chat_conversations')->where('id', $id)->first();
    if (!$conversation || ((int) $conversation->buyer_user_id !== (int) $user->ID && (int) $conversation->seller_user_id !== (int) $user->ID)) {
        return $amnahiCors(response()->json(['message' => 'غير مسموح'], 403));
    }

    if (!amnahiEmailVerified((int) $user->ID)) {
        return $amnahiCors(response()->json(['message' => 'أكّدي إيميلك الأول من الرابط اللي وصلك، أو اطلبي رابط جديد من حسابك', 'code' => 'email_unverified'], 403));
    }

    $data = $request->validate(['body' => 'required|string|max:2000']);

    $messageId = DB::table('chat_messages')->insertGetId([
        'conversation_id' => $id,
        'sender_user_id' => $user->ID,
        'body' => $data['body'],
        'created_at' => now(),
        'updated_at' => now(),
    ]);

    DB::table('chat_conversations')->where('id', $id)->update(['updated_at' => now()]);

    // Email the other side (throttled inside the helper), never blocking the chat.
    try {
        $recipientId = (int) $conversation->buyer_user_id === (int) $user->ID
            ? (int) $conversation->seller_user_id
            : (int) $conversation->buyer_user_id;
        amnahiMailNewMessage($recipientId, (int) $user->ID, (int) $conversation->listing_id, (int) $id);
        $preview = Str::limit(trim($data['body']), 100);
        mobilePushLater($recipientId, [
            'ar' => [$user->display_name ?: 'رسالة جديدة', $preview],
            'en' => [$user->display_name ?: 'New message', $preview],
        ], ['type' => 'chat', 'conversation_id' => $id]);
    } catch (\Throwable $e) {
        report($e);
    }

    return $amnahiCors(response()->json(['data' => ['id' => $messageId]], 201));
})->middleware('throttle:amnahi-chat');
