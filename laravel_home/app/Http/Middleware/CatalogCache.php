<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

/**
 * Keeps public catalog answers for a minute, so visitors looking at the same pages don't each open a database
 * connection. If the database refuses, the last good copy (up to a day old) is served instead of an error.
 * Prices and stock are checked live in the cart and again when the order is created.
 */
class CatalogCache
{
    private const FRESH = 60;
    private const KEEP = 86400;
    private const PARAMS = ['lang', 'limit', 'per_page', 'page', 'offer', 'category', 'size'];

    public function handle(Request $request, Closure $next)
    {
        // Free-form queries (search, ids, prices) have endless variants: never stored.
        if (! $request->isMethod('GET') || array_diff(array_keys($request->query()), self::PARAMS)) {
            return $next($request);
        }

        $query = array_map(fn ($v) => is_scalar($v) ? (string) $v : '', $request->query());
        $query['lang'] = apiRequestLang($request);
        ksort($query);
        $key = 'catalog:' . sha1($request->getSchemeAndHttpHost() . $request->path() . '?' . http_build_query($query));

        $hit = Cache::get($key);
        if ($hit && time() - $hit['at'] < self::FRESH) {
            return $this->serve($hit['body'], 'hit');
        }

        // One visitor refreshes an old copy; the others get it meanwhile.
        $lock = $hit ? Cache::lock($key . ':refresh', 15) : null;
        if ($lock && ! $lock->get()) {
            return $this->serve($hit['body'], 'stale');
        }

        try {
            $response = $next($request);
            if ($response->getStatusCode() === 200) {
                $data = json_decode((string) $response->getContent(), true)['data'] ?? null;
                if (! empty($data)) {
                    Cache::put($key, ['at' => time(), 'body' => $response->getContent()], self::KEEP);
                }
            } elseif ($hit && $response->getStatusCode() >= 500) {
                return $this->serve($hit['body'], 'stale');
            }

            return $response;
        } finally {
            $lock?->release();
        }
    }

    private function serve(string $body, string $state)
    {
        return response($body, 200, [
            'Content-Type' => 'application/json',
            'Access-Control-Allow-Origin' => styCorsOrigin(),
            'Vary' => 'Origin',
            'X-Catalog-Cache' => $state,
        ]);
    }
}
