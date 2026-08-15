<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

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
$code = preg_replace('/\D+/', '', (string) $payload['code']);

if (!preg_match('/^\+989\d{9}$/', $receiver) || !preg_match('/^\d{6}$/', $code)) {
    http_response_code(422);
    echo json_encode(['ok' => false, 'error' => 'INVALID_RECIPIENT_OR_CODE']);
    exit;
}

$body = json_encode([
    'sending_type' => 'pattern',
    'from_number' => (string) $config['sender'],
    'code' => (string) $config['pattern_code'],
    'recipients' => [$receiver],
    'params' => ['code' => $code],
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
    http_response_code(502);
    echo json_encode(['ok' => false, 'error' => 'PROVIDER_FAILED', 'status' => $providerStatus]);
    exit;
}

echo json_encode(['ok' => true]);
