<?php

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| /play game: points, wardrobe and saved designs per signed-in account
|--------------------------------------------------------------------------
| Stored in wp_usermeta 'styliiiish_game' (JSON). The server works the points out itself:
| the puzzle's start time is kept here (POST /api/game/start), so the speed bonus can't be
| claimed from the browser, and each dress pays once per level. Points are display-only for
| now (no coupon yet). $amnahiAuthUser / $amnahiCors come from routes/amnahi.php.
*/

const STY_GAME_GRIDS = [1 => 30, 3 => 20, 4 => 40, 5 => 70];  // level -> base points (1 = 'design your dress': put the cut dress back on the mannequin; 3-5 = photo puzzle grid)
const STY_GAME_MIN_SECONDS = [1 => 6, 3 => 3, 4 => 6, 5 => 10]; // faster than this isn't a real solve
const STY_GAME_MIX_POINTS = 40;   // 'design your dress' combos: pieces of different dresses worn together (parts/manifest.json 'mixes')
const STY_GAME_MIX_MIN_SECONDS = 6;
const STY_GAME_MAX_DESIGNS = 50;

RateLimiter::for('game', fn (Request $r) => Limit::perMinute(40)->by('game|' . $r->ip()));

function styGameLoad(int $userId): array
{
    $raw = DB::table('wp_usermeta')->where('user_id', $userId)->where('meta_key', 'styliiiish_game')->value('meta_value');
    $s = $raw ? json_decode((string) $raw, true) : null;

    return [
        'points' => (int) ($s['points'] ?? 0),
        'solved' => array_values(array_filter((array) ($s['solved'] ?? []), 'is_string')),
        'wardrobe' => array_values(array_map('intval', (array) ($s['wardrobe'] ?? []))),
        'designs' => array_values((array) ($s['designs'] ?? [])),
    ];
}

function styGameSave(int $userId, array $s): void
{
    $json = json_encode($s);
    $exists = DB::table('wp_usermeta')->where('user_id', $userId)->where('meta_key', 'styliiiish_game')->exists();
    if ($exists) {
        DB::table('wp_usermeta')->where('user_id', $userId)->where('meta_key', 'styliiiish_game')->update(['meta_value' => $json]);
    } else {
        DB::table('wp_usermeta')->insert(['user_id' => $userId, 'meta_key' => 'styliiiish_game', 'meta_value' => $json]);
    }
}

// How many combos the game has (parts/manifest.json, made on the PC and uploaded with the pieces).
function styGameMixCount(): int
{
    return Cache::remember('game-mix-count', 600, function () {
        $file = base_path('../wp-content/uploads/tryon/parts/manifest.json');
        $m = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;

        return is_array($m['mixes'] ?? null) ? count($m['mixes']) : 0;
    });
}

// Only dresses that are in the game (the try-on manifest made nightly on the VPS).
function styGameDressIds(): array
{
    return Cache::remember('game-dress-ids', 600, function () {
        $file = base_path('../wp-content/uploads/tryon/manifest.json');
        $m = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;

        return array_map('intval', (array) ($m['ids'] ?? []));
    });
}

$gameAuth = function (Request $request) use ($amnahiAuthUser) {
    $user = $amnahiAuthUser($request);

    return $user ? (int) $user->ID : 0;
};

$gameReply = fn (array $s, array $extra = []) => response()->json(array_merge([
    'points' => $s['points'],
    'solved' => $s['solved'],
    'wardrobe' => $s['wardrobe'],
    'designs' => $s['designs'],
], $extra));

Route::get('/api/game', function (Request $request) use ($amnahiCors, $gameAuth, $gameReply) {
    $uid = $gameAuth($request);
    if (!$uid) {
        return $amnahiCors(response()->json(['message' => 'Unauthorized'], 401));
    }

    return $amnahiCors($gameReply(styGameLoad($uid)));
})->middleware('throttle:game');

// A puzzle (dress + level) was shuffled: the clock starts here.
Route::post('/api/game/start', function (Request $request) use ($amnahiCors, $gameAuth) {
    $uid = $gameAuth($request);
    if (!$uid) {
        return $amnahiCors(response()->json(['message' => 'Unauthorized'], 401));
    }
    if ($request->has('mix')) {
        $mix = (int) $request->input('mix');
        if ($mix < 0 || $mix >= styGameMixCount()) {
            return $amnahiCors(response()->json(['message' => 'Invalid puzzle'], 422));
        }
        Cache::put("game-start|{$uid}|mix|{$mix}", microtime(true), 7200);

        return $amnahiCors(response()->json(['ok' => true]));
    }
    $dress = (int) $request->input('dress_id');
    $grid = (int) $request->input('grid');
    if (!isset(STY_GAME_GRIDS[$grid]) || !in_array($dress, styGameDressIds(), true)) {
        return $amnahiCors(response()->json(['message' => 'Invalid puzzle'], 422));
    }
    Cache::put("game-start|{$uid}|{$dress}|{$grid}", microtime(true), 7200);

    return $amnahiCors(response()->json(['ok' => true]));
})->middleware('throttle:game');

Route::post('/api/game/solve', function (Request $request) use ($amnahiCors, $gameAuth, $gameReply) {
    $uid = $gameAuth($request);
    if (!$uid) {
        return $amnahiCors(response()->json(['message' => 'Unauthorized'], 401));
    }
    if ($request->has('mix')) {
        $mix = (int) $request->input('mix');
        $started = ($mix >= 0 && $mix < styGameMixCount()) ? Cache::pull("game-start|{$uid}|mix|{$mix}") : null;
        if (!$started) {
            return $amnahiCors(response()->json(['message' => 'Puzzle not started'], 422));
        }
        $seconds = (int) round(microtime(true) - (float) $started);
        if ($seconds < STY_GAME_MIX_MIN_SECONDS) {
            return $amnahiCors(response()->json(['message' => 'Too fast'], 422));
        }
        $s = styGameLoad($uid);
        $key = "mix-{$mix}";
        $already = in_array($key, $s['solved'], true);
        $awarded = $already ? 0 : STY_GAME_MIX_POINTS + max(0, 30 - intdiv($seconds, 10));
        if (!$already) {
            $s['points'] += $awarded;
            $s['solved'][] = $key;
        }
        styGameSave($uid, $s);

        return $amnahiCors($gameReply($s, ['awarded' => $awarded, 'already' => $already, 'seconds' => $seconds]));
    }
    $dress = (int) $request->input('dress_id');
    $grid = (int) $request->input('grid');
    if (!isset(STY_GAME_GRIDS[$grid]) || !in_array($dress, styGameDressIds(), true)) {
        return $amnahiCors(response()->json(['message' => 'Invalid puzzle'], 422));
    }
    $startKey = "game-start|{$uid}|{$dress}|{$grid}";
    $started = Cache::pull($startKey);
    if (!$started) {
        return $amnahiCors(response()->json(['message' => 'Puzzle not started'], 422));
    }
    $seconds = (int) round(microtime(true) - (float) $started);
    if ($seconds < STY_GAME_MIN_SECONDS[$grid]) {
        return $amnahiCors(response()->json(['message' => 'Too fast'], 422));
    }

    $s = styGameLoad($uid);
    $key = "{$dress}-{$grid}";
    $already = in_array($key, $s['solved'], true);
    $awarded = $already ? 0 : STY_GAME_GRIDS[$grid] + max(0, 30 - intdiv($seconds, 10));
    if (!$already) {
        $s['points'] += $awarded;
        $s['solved'][] = $key;
    }
    if (!in_array($dress, $s['wardrobe'], true)) {
        $s['wardrobe'][] = $dress;
    }
    styGameSave($uid, $s);

    return $amnahiCors($gameReply($s, ['awarded' => $awarded, 'already' => $already, 'seconds' => $seconds]));
})->middleware('throttle:game');

Route::post('/api/game/design', function (Request $request) use ($amnahiCors, $gameAuth, $gameReply) {
    $uid = $gameAuth($request);
    if (!$uid) {
        return $amnahiCors(response()->json(['message' => 'Unauthorized'], 401));
    }
    $s = styGameLoad($uid);
    $design = [];
    // 'design your dress': a dress the player put back together, with her own colour per piece
    if ($request->input('kind') === 'build') {
        $isMix = $request->has('mix');
        $dress = $isMix ? (int) $request->input('mix') : (int) $request->input('dress_id');
        if (!in_array($isMix ? "mix-{$dress}" : "{$dress}-1", $s['solved'], true)) {
            return $amnahiCors(response()->json(['message' => 'Put the dress together first'], 422));
        }
        $colors = [];
        foreach (['bodice', 'sleeves', 'skirt'] as $part) {
            $c = (string) $request->input("colors.$part", '');
            if ($c !== '' && !preg_match('/^#[0-9a-fA-F]{6}$/', $c)) {
                return $amnahiCors(response()->json(['message' => 'Invalid colour'], 422));
            }
            $colors[$part] = $c;
        }
        $design = ['kind' => 'build', ($isMix ? 'mix' : 'dress') => $dress, 'colors' => $colors, 'at' => time() * 1000];
        $s['designs'] = array_slice(array_merge($s['designs'], [$design]), -STY_GAME_MAX_DESIGNS);
        styGameSave($uid, $s);

        return $amnahiCors($gameReply($s));
    }
    foreach (['top', 'mid', 'skirt'] as $part) {
        $id = (int) $request->input($part);
        if (!in_array($id, $s['wardrobe'], true)) {
            return $amnahiCors(response()->json(['message' => 'Not in your wardrobe'], 422));
        }
        $design[$part] = $id;
    }
    $design['at'] = time() * 1000;
    $s['designs'] = array_slice(array_merge($s['designs'], [$design]), -STY_GAME_MAX_DESIGNS);
    styGameSave($uid, $s);

    return $amnahiCors($gameReply($s));
})->middleware('throttle:game');
