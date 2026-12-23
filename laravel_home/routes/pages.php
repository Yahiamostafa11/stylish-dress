<?php

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

/*
 * Pages the React site needs the database for: real 404s for dresses, and the sitemap.
 * hybrid-router.php sends /product/..., the old /item/... links and the sitemap addresses here.
 */

/**
 * Published dresses, without امنحي (those have their own pages): what /api/products/{id} can open.
 * $listedOnly also leaves out the ones hidden from the catalog, like /api/products.
 */
function styStoreProducts(bool $listedOnly = false)
{
    return DB::table('wp_posts as p')
        ->where('p.post_type', 'product')
        ->where('p.post_status', 'publish')
        ->whereNotExists(function ($sub) use ($listedOnly) {
            $sub->select(DB::raw(1))
                ->from('wp_term_relationships as tr')
                ->join('wp_term_taxonomy as tt', 'tr.term_taxonomy_id', '=', 'tt.term_taxonomy_id')
                ->join('wp_terms as t', 'tt.term_id', '=', 't.term_id')
                ->whereColumn('tr.object_id', 'p.ID')
                ->where(function ($w) use ($listedOnly) {
                    $w->where(fn ($a) => $a->where('tt.taxonomy', 'product_cat')->where('t.slug', 'amnahi'));
                    if ($listedOnly) {
                        $w->orWhere(fn ($h) => $h->where('tt.taxonomy', 'product_visibility')->where('t.slug', 'exclude-from-catalog'));
                    }
                });
        });
}

// /product/{id} → the React page, with status 404 when there is no such dress.
// /product/{slug} and /item/{slug} (Google Shopping feed, old links) → 301 to /product/{id}.
Route::get('/api/_page/product/{ref}', function (string $ref) {
    $id = null;
    $known = true;
    try {
        if (ctype_digit($ref)) {
            $known = styStoreProducts()->where('p.ID', (int) $ref)->exists();
        } else {
            // WordPress stores Arabic slugs percent-encoded in lowercase.
            $id = styStoreProducts()->whereIn('p.post_name', array_unique([$ref, strtolower(rawurlencode($ref))]))->value('p.ID');
            $known = $id !== null;
        }
    } catch (Throwable $e) {
        report($e); // database busy: show the page as usual, never a false "not found"
    }

    if ($id !== null) {
        $query = (string) request()->getQueryString(); // keep gclid / utm for the ads reports

        return redirect('/product/' . (int) $id . ($query !== '' ? '?' . $query : ''), 301);
    }

    return response((string) file_get_contents(dirname(base_path()) . '/react-dist/index.html'), $known ? 200 : 404)
        ->header('Content-Type', 'text/html; charset=UTF-8')
        ->header('Content-Security-Policy', defined('STY_REACT_CSP') ? STY_REACT_CSP : "default-src 'self'");
})->where('ref', '.+')->withoutMiddleware('web');

Route::get('/api/_page/sitemap', function () {
    $xml = Cache::remember('sty-sitemap', 3600, function () {
        $base = 'https://styliiiish.com';
        $urls = [];
        foreach (['', 'shop', 'rent', 'marketplace', 'sell', 'about', 'contact', 'reviews', 'faq', 'privacy-policy', 'terms-conditions',
            'refund-policy', 'shipping-policy', 'cookie-policy', 'marketplace-policy'] as $page) {
            $urls[] = [$base . '/' . $page, null];
        }

        $categories = DB::table('wp_term_taxonomy as tt')
            ->join('wp_terms as t', 't.term_id', '=', 'tt.term_id')
            ->where('tt.taxonomy', 'product_cat')->where('tt.count', '>', 0)
            ->whereNotIn('t.slug', ['used-dress', 'amnahi', 'uncategorized'])
            ->orderBy('t.slug')->pluck('t.slug');
        foreach ($categories as $slug) {
            $urls[] = [$base . '/shop?category=' . rawurlencode(rawurldecode($slug)), null];
        }

        foreach (styStoreProducts(true)->orderByDesc('p.ID')->get(['p.ID', 'p.post_modified_gmt']) as $p) {
            $time = strtotime($p->post_modified_gmt . ' UTC');
            $urls[] = [$base . '/product/' . (int) $p->ID, $time > 0 ? gmdate('Y-m-d\TH:i:s\Z', $time) : null];
        }

        $out = '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
        foreach ($urls as [$loc, $lastmod]) {
            $out .= '<url><loc>' . htmlspecialchars($loc, ENT_XML1 | ENT_QUOTES, 'UTF-8') . '</loc>' . ($lastmod ? "<lastmod>$lastmod</lastmod>" : '') . "</url>\n";
        }

        return $out . '</urlset>';
    });

    return response($xml)->header('Content-Type', 'application/xml; charset=UTF-8')->header('Cache-Control', 'public, max-age=3600');
})->withoutMiddleware('web');
