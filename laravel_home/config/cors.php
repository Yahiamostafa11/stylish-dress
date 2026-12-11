<?php

/*
| Laravel's built-in CORS layer (HandleCors) runs on every /api request. Without this file it uses the
| framework default, allowed_origins = ['*'], which overrode the per-route headers. Only our own site may
| call the API from a browser; the mobile app is not a browser, so CORS doesn't apply to it.
*/

$origins = array_values(array_unique(array_filter([
    'https://styliiiish.com',
    'https://www.styliiiish.com',
    rtrim((string) env('FRONTEND_URL', ''), '/'),
])));

if (env('APP_ENV') === 'local') {
    $origins[] = 'http://localhost:5173';
    $origins[] = 'http://127.0.0.1:5173';
}

return [
    'paths' => ['api/*'],
    'allowed_methods' => ['*'],
    'allowed_origins' => $origins,
    'allowed_origins_patterns' => [],
    'allowed_headers' => ['*'],
    'exposed_headers' => [],
    'max_age' => 0,
    'supports_credentials' => false,
];
