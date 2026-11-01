<?php
// Temporary public-asset diagnostic only. No ERP API, sessions or arbitrary targets.
header('Cache-Control: no-store, no-transform');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex, nofollow');
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
function fail_probe($status, $message) {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(array('error' => $message));
    exit;
}
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    header('Allow: GET');
    fail_probe(405, 'GET only');
}
// Automatically retire the endpoint; no permanent proxy is introduced.
if (time() > 1792281600) fail_probe(410, 'Diagnostic expired'); // 2026-10-18 00:00 UTC
$paths = array(
    '/_next/static/css/index.DkvZDHIm.css',
    '/_next/static/css/page.BjgGA3Uc.css',
    '/_next/static/chunks/index-BROvNwz7.js',
    '/_next/static/chunks/rolldown-runtime-D8crsZiy.js',
    '/_next/static/chunks/framework-BAgm_b2f.js',
    '/_next/static/chunks/layout-segment-context-CA8e6xOi.js',
    '/_next/static/chunks/page-bUQH-6eb.js',
    '/_next/static/chunks/dialog-focus-CH79DrF5.js'
);
if (isset($_GET['control']) && $_GET['control'] === '1' && count($_GET) === 1) {
    header('Content-Type: application/octet-stream');
    echo str_repeat('BPA public network control 20261015\n', 32768);
    exit;
}
if (count($_GET) !== 1 || !isset($_GET['asset']) || !is_string($_GET['asset']) || !preg_match('/^[0-7]$/D', $_GET['asset'])) fail_probe(400, 'Invalid public asset');
if (!function_exists('curl_init')) fail_probe(503, 'cURL unavailable');
// Bound shared-host load without keeping client identifiers or request logs.
$lock = fopen(__DIR__ . '/rate-state.php', 'c+');
if (!$lock || !flock($lock, LOCK_EX)) fail_probe(503, 'Diagnostic busy');
$raw = stream_get_contents($lock);
$state = json_decode(substr($raw, 9, -3), true);
$now = time();
if (!is_array($state) || $now - $state['start'] >= 600) $state = array('start' => $now, 'count' => 0);
if ($state['count'] >= 120) { flock($lock, LOCK_UN); fclose($lock); fail_probe(429, 'Diagnostic rate limit'); }
$state['count']++;
ftruncate($lock, 0); rewind($lock);
fwrite($lock, '<?php /* ' . json_encode($state) . ' */');
flock($lock, LOCK_UN); fclose($lock); @chmod(__DIR__ . '/rate-state.php', 0600);
$ch = curl_init('https://erp.evotecmed.com' . $paths[(int) $_GET['asset']]);
$body = '';
curl_setopt_array($ch, array(
    CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
    CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
    CURLOPT_CONNECTTIMEOUT => 6,
    CURLOPT_TIMEOUT => 15,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_SSL_VERIFYPEER => true,
    CURLOPT_SSL_VERIFYHOST => 2,
    CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
    CURLOPT_HTTPHEADER => array('Accept-Encoding: identity'),
    CURLOPT_USERAGENT => 'BPA-Public-Network-Diagnostic/20261015',
    CURLOPT_WRITEFUNCTION => function ($handle, $chunk) use (&$body) {
        if (strlen($body) + strlen($chunk) > 2097152) return 0;
        $body .= $chunk;
        return strlen($chunk);
    }
));
$ok = curl_exec($ch);
$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
$ms = (int) round(curl_getinfo($ch, CURLINFO_TOTAL_TIME) * 1000);
$errno = curl_errno($ch);
curl_close($ch);
if ($ok === false || $status !== 200) fail_probe(502, 'Upstream incomplete; HTTP ' . $status . '; cURL ' . $errno);
header('Content-Type: application/octet-stream');
header('X-BPA-Upstream-Ms: ' . $ms);
header('X-BPA-SHA256: ' . hash('sha256', $body));
echo $body;
