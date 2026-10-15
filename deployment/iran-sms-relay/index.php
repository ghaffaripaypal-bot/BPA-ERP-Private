<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('Vary: Origin');
// Both are production entry points of the same ERP. Keep HMAC mandatory;
// CORS only lets its browser read the relay response, never authorizes sending.
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedOrigins = ['https://kavkanabadi.site', 'https://erp.evotecmed.com'];
if ($origin !== '' && !in_array($origin, $allowedOrigins, true)) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'ORIGIN_NOT_ALLOWED']);
    exit;
}
if ($origin !== '') header('Access-Control-Allow-Origin: ' . $origin);
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-BPA-Timestamp, X-BPA-Signature');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['ok' => false, 'error' => 'METHOD_NOT_ALLOWED']);
    exit;
}

$configPath = dirname(__DIR__) . '/relay-config.php';
if (!is_file($configPath)) {
    http_response_code(503);
    echo json_encode(['ok' => false, 'error' => 'RELAY_NOT_CONFIGURED']);
    exit;
}

$config = require $configPath;
$rawBody = file_get_contents('php://input') ?: '';
$timestamp = $_SERVER['HTTP_X_BPA_TIMESTAMP'] ?? '';
$signature = $_SERVER['HTTP_X_BPA_SIGNATURE'] ?? '';
$now = time();

if (!ctype_digit($timestamp) || abs($now - (int) $timestamp) > 120) {
    http_response_code(401);
    echo json_encode(['ok' => false, 'error' => 'EXPIRED_REQUEST']);
    exit;
}

$expected = hash_hmac('sha256', $timestamp . '.' . $rawBody, (string) $config['relay_secret']);
if ($signature === '' || !hash_equals($expected, $signature)) {
    http_response_code(401);
    echo json_encode(['ok' => false, 'error' => 'INVALID_SIGNATURE']);
    exit;
}

$payload = json_decode($rawBody, true);
if (!is_array($payload) || !isset($payload['mobile'], $payload['code'])) {
    http_response_code(422);
    echo json_encode(['ok' => false, 'error' => 'INVALID_PAYLOAD']);
    exit;
}

$mobile = preg_replace('/\D+/', '', (string) $payload['mobile']);
if (str_starts_with($mobile, '0')) $mobile = '98' . substr($mobile, 1);
if (!str_starts_with($mobile, '98')) $mobile = '98' . $mobile;
$receiver = '+' . $mobile;
$event = trim((string) ($payload['event'] ?? 'pin_recovery'));
$value = trim((string) $payload['code']);
$providedParams = is_array($payload['params'] ?? null) ? $payload['params'] : [];
$params = ['code' => $value];
foreach ($providedParams as $key => $paramValue) {
    if (is_string($key) && preg_match('/^[A-Za-z][A-Za-z0-9_]{0,40}$/', $key) && is_scalar($paramValue)) {
        $params[$key] = mb_substr(trim((string) $paramValue), 0, 140);
    }
}
$patternMap = [
    'pin_recovery' => (string) $config['pattern_code'],
    'purchase_created' => (string) ($config['purchase_manager_pattern'] ?? 'k51vi7wwib03if6'),
    'purchase_approved' => (string) ($config['purchase_buyer_pattern'] ?? '28a32lbyedw5aba'),
];
$patternKey = str_starts_with($event, 'purchase_created') ? 'purchase_created'
    : (str_starts_with($event, 'purchase_approved') ? 'purchase_approved' : 'pin_recovery');
$patternCode = $patternMap[$patternKey];

if (!preg_match('/^\+989\d{9}$/', $receiver) || !preg_match('/^\d{6}$/', $value)) {
    http_response_code(422);
    echo json_encode(['ok' => false, 'error' => 'INVALID_RECIPIENT_OR_CODE']);
    exit;
}

$body = json_encode([
    'sending_type' => 'pattern',
    'from_number' => (string) $config['sender'],
    'code' => $patternCode,
    'recipients' => [$receiver],
    'params' => $params,
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

$ch = curl_init('https://edge.ippanel.com/v1/api/send');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT => 20,
    CURLOPT_HTTPHEADER => [
        'Content-Type: application/json',
        'Authorization: ' . (string) $config['ippanel_api_key'],
    ],
    CURLOPT_POSTFIELDS => $body,
]);
$providerBody = curl_exec($ch);
$providerStatus = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
$curlError = curl_error($ch);
curl_close($ch);

if ($providerStatus < 200 || $providerStatus >= 300) {
    error_log('BPA_SMS_RELAY_FAILED status=' . $providerStatus . ' curl=' . $curlError);
    if ($providerStatus === 429) header('Retry-After: 60');
    http_response_code($providerStatus === 429 ? 429 : 502);
    // Return enough of the provider validation detail for the ERP operator to
    // correct an unapproved pattern or a mismatched variable in IPPanel.
    echo json_encode(['ok' => false, 'error' => 'PROVIDER_FAILED', 'status' => $providerStatus, 'detail' => mb_substr((string) $providerBody, 0, 1000)]);
    exit;
}

echo json_encode(['ok' => true, 'pattern' => $patternKey]);
