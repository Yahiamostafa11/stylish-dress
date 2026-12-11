<?php
/**
 * Plugin Name: Styliiiish XML-RPC Lockdown
 * Description: Closes xmlrpc.php (password guessing, system.multicall, pingbacks) except for Jetpack.
 *
 * WHY: xmlrpc.php accepts a username/password on every call and system.multicall lets one request
 * try hundreds of passwords, bypassing login limits on the admin accounts. Nothing on this site uses it
 * except Jetpack (connected). WordPress.com calls xmlrpc.php?for=jetpack, and for those requests Jetpack
 * itself switches off cookie/password login and exposes only its own token-signed methods
 * (jetpack-connection Manager::setup_xmlrpc_handlers), so they are left to Jetpack.
 */

if (!defined('ABSPATH')) {
    exit;
}

if (defined('XMLRPC_REQUEST') && XMLRPC_REQUEST && (($_GET['for'] ?? '') !== 'jetpack')) {
    status_header(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'XML-RPC is disabled on this site.';
    exit;
}

add_filter('wp_headers', function ($headers) {
    unset($headers['X-Pingback']);
    return $headers;
});
