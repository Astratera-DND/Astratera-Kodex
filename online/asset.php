<?php
/** Kodex online – serves one picture / audio / file of the workspace (login required), with Range support for audio and video. */
require_once __DIR__ . '/_lib.php';
if (!kodex_user()) { http_response_code(401); exit('login required'); }
$rel = (string)($_GET['f'] ?? '');
if (strpos($rel, 'assets/') !== 0) { http_response_code(404); exit; }
$file = kodex_path($rel);
if (!$file || !is_file($file)) { http_response_code(404); exit('not found'); }
$types = ['png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'gif' => 'image/gif', 'webp' => 'image/webp', 'avif' => 'image/avif', 'svg' => 'image/svg+xml', 'mp3' => 'audio/mpeg', 'ogg' => 'audio/ogg', 'wav' => 'audio/wav', 'm4a' => 'audio/mp4', 'flac' => 'audio/flac', 'mp4' => 'video/mp4', 'webm' => 'video/webm', 'pdf' => 'application/pdf'];
$ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
$size = filesize($file); $start = 0; $end = $size - 1;
session_write_close();
header('Content-Type: ' . ($types[$ext] ?? 'application/octet-stream'));
header('X-Content-Type-Options: nosniff'); header("Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'");
header('Cache-Control: private, max-age=31536000, immutable'); header('Accept-Ranges: bytes');
if (isset($_SERVER['HTTP_RANGE']) && preg_match('/bytes=(\d*)-(\d*)/', $_SERVER['HTTP_RANGE'], $m) && ($m[1] !== '' || $m[2] !== '')) {
    if ($m[1] === '') { $start = max(0, $size - (int)$m[2]); } else { $start = (int)$m[1]; if ($m[2] !== '') $end = min($end, (int)$m[2]); }
    if ($start > $end || $start >= $size) { http_response_code(416); header("Content-Range: bytes */$size"); exit; }
    http_response_code(206); header("Content-Range: bytes $start-$end/$size");
}
header('Content-Length: ' . ($end - $start + 1));
$fh = fopen($file, 'rb'); fseek($fh, $start); $left = $end - $start + 1;
while ($left > 0 && !feof($fh)) { $chunk = fread($fh, min(1 << 20, $left)); echo $chunk; $left -= strlen($chunk); flush(); }
fclose($fh);
