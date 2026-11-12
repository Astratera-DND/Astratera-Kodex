<?php
/**
 * Kodex online – the file store behind the browser app.
 *   GET  ?op=load            every page / setting (not pictures, not backups) in one answer
 *   GET  ?op=read&path=...   one file (backups are loaded on demand)
 *   POST ?op=batch           {ops:[{o:"w",p,t|b} | {o:"d",p} | {o:"r",p,to}]}  write / delete / rename
 */
require_once __DIR__ . '/_lib.php';
$op = $_GET['op'] ?? '';

if ($op === 'load') {
    kodex_require_api(false);
    $root = kodex_root();
    $files = []; $stubs = [];
    if (is_dir($root)) {
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            if (!$f->isFile()) continue;
            $rel = str_replace('\\', '/', substr($f->getPathname(), strlen($root) + 1));
            if (kodex_path($rel) === null) continue;
            if (strpos($rel, 'assets/') === 0 || strpos($rel, 'backups/') === 0) { $stubs[$rel] = $f->getSize(); continue; }
            if (substr($rel, -4) === '.tmp') continue;
            $files[$rel] = file_get_contents($f->getPathname());
        }
    }
    if (function_exists('ob_gzhandler')) ob_start('ob_gzhandler');
    header('Content-Type: application/json; charset=utf-8'); header('Cache-Control: no-store');
    echo json_encode(['files' => (object)$files, 'stubs' => (object)$stubs, 'rev' => kodex_rev(), 'ws' => kodex_ws(), 'user' => kodex_user()['username']], JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

if ($op === 'read') {
    kodex_require_api(false);
    $file = kodex_path((string)($_GET['path'] ?? ''));
    if (!$file || !is_file($file)) kodex_fail(404, 'no such file');
    $data = file_get_contents($file);
    header('Content-Type: application/json'); header('Cache-Control: no-store');
    echo json_encode(preg_match('//u', $data) && !preg_match('/\.(png|jpe?g|gif|webp|avif|mp3|ogg|wav|m4a|flac|mp4|webm|pdf)$/i', $file) ? ['text' => $data] : ['b64' => base64_encode($data)]);
    exit;
}

if ($op === 'batch' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    kodex_require_api(true);
    $in = json_decode(file_get_contents('php://input'), true);
    if (!is_array($in) || !isset($in['ops']) || !is_array($in['ops'])) kodex_fail(400, 'bad request');
    foreach ($in['ops'] as $op1) { // check everything first, so a bad entry never leaves a half-applied batch
        if (!is_array($op1) || !in_array($op1['o'] ?? '', ['w', 'd', 'r'], true)) kodex_fail(400, 'unknown op');
        if (!kodex_path((string)($op1['p'] ?? ''))) kodex_fail(400, 'bad path: ' . ($op1['p'] ?? ''));
        if (($op1['o'] ?? '') === 'r' && !kodex_path((string)($op1['to'] ?? ''))) kodex_fail(400, 'bad path: ' . ($op1['to'] ?? ''));
    }
    // one writer at a time: a second tab / device that still holds an older state is told to reload instead of overwriting
    $lock = fopen(kodex_lockfile(), 'c'); flock($lock, LOCK_EX);
    if ((int)($in['rev'] ?? -1) !== kodex_rev()) { flock($lock, LOCK_UN); kodex_fail(409, 'changed elsewhere'); }
    $done = 0;
    foreach ($in['ops'] as $op1) {
        $o = $op1['o'] ?? '';
        $file = kodex_path((string)$op1['p']);
        if ($o === 'w') {
            $data = isset($op1['b']) ? base64_decode((string)$op1['b'], true) : (string)($op1['t'] ?? '');
            if ($data === false) kodex_fail(400, 'bad data');
            kodex_mkparent($file);
            $tmp = $file . '.part' . getmypid();
            if (file_put_contents($tmp, $data, LOCK_EX) === false) kodex_fail(500, 'cannot write');
            if (!@rename($tmp, $file)) { @unlink($file); if (!@rename($tmp, $file)) { @unlink($tmp); kodex_fail(500, 'cannot replace file'); } }
        } elseif ($o === 'd') {
            if (is_dir($file)) { // a whole folder (trash cleanup) – never the workspace itself
                $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($file, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
                foreach ($it as $f) { $f->isDir() ? @rmdir($f->getPathname()) : @unlink($f->getPathname()); }
                @rmdir($file);
            } else { @unlink($file); }
        } elseif ($o === 'r') {
            $to = kodex_path((string)($op1['to'] ?? ''));
            if (!$to || !file_exists($file)) kodex_fail(400, 'bad rename');
            kodex_mkparent($to); @unlink($to); if (!@rename($file, $to)) kodex_fail(500, 'cannot rename');
        } else kodex_fail(400, 'unknown op');
        $done++;
    }
    $rev = kodex_rev(true); flock($lock, LOCK_UN);
    header('Content-Type: application/json'); echo json_encode(['ok' => true, 'done' => $done, 'rev' => $rev]);
    exit;
}
kodex_fail(404, 'unknown operation');
