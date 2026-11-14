<?php
/**
 * Kodex online – sync endpoint for the desktop app (two-way sync of one campaign). Key auth (see kodex-config.php 'sync_key').
 *   GET  ?op=campaigns                      the campaigns on the server { dir: name }
 *   GET  ?w=<campaign>&op=ping
 *   GET  ?w=&op=manifest                     { files: { path: { h, z } }, rev }   h = sha1 of the content (json) or "s<size>" (pictures / audio), z = bytes
 *   GET  ?w=&op=get&path=                    the raw file
 *   POST ?w=&op=put&path=&offset=&total=&if=  a chunk of a file (raw body). The last chunk (offset+len = total) installs it atomically.
 *                                            if = the sha1 the file must still have ("none" = must not exist) – otherwise 409
 *   POST ?w=&op=delete&path=&if=
 *   POST ?w=&op=begin | op=done              bumps the revision (open browser tabs are told to reload) and takes / releases nothing else
 * Only the campaign's own data files are reachable (codex.json, names / ideas / timelines / dcchecks .json, pages/, synced/, trash/, assets/, index.json).
 */
require_once __DIR__ . '/_lib.php';
kodex_sync_auth();
$op = (string)($_GET['op'] ?? '');
header('Cache-Control: no-store');

/** Is this a file the sync may touch? */
function sync_wanted(string $rel): bool {
    if (kodex_path($rel) === null) return false;
    if (in_array($rel, ['codex.json', 'names.json', 'ideas.json', 'timelines.json', 'dcchecks.json', 'lore.json', 'todos.json', 'index.json', 'index.version'], true)) return true;
    return (bool)preg_match('#^(pages|synced|trash|assets)/[^/]+$#', $rel);
}
function sync_hash(string $file, string $rel): string {
    if (strpos($rel, 'assets/') === 0) return 's' . filesize($file);
    static $cache = null, $dirty = false;
    $cf = kodex_root() . '/.synccache.json';
    if ($cache === null) { $cache = is_file($cf) ? (json_decode((string)file_get_contents($cf), true) ?: []) : []; register_shutdown_function(function () use (&$cache, &$dirty, $cf) { if ($dirty) @file_put_contents($cf, json_encode($cache), LOCK_EX); }); }
    $st = @stat($file); $sig = $st ? $st['mtime'] . ':' . $st['size'] : '';
    if (isset($cache[$rel]) && $cache[$rel][0] === $sig) return $cache[$rel][1];
    $h = sha1_file($file); $cache[$rel] = [$sig, $h]; $dirty = true; return $h;
}
function sync_json($data, int $code = 200): void { http_response_code($code); header('Content-Type: application/json; charset=utf-8'); echo json_encode($data, JSON_INVALID_UTF8_SUBSTITUTE); exit; }
function sync_current(string $rel): ?string { $f = kodex_path($rel); return $f && is_file($f) ? sync_hash($f, $rel) : null; }
/** Is the precondition `if` met? ("none" = the file must not exist, a hash = it must have exactly this content, absent = no check) */
function sync_if_ok(string $rel): bool {
    if (!isset($_GET['if'])) return true; $want = (string)$_GET['if']; $cur = sync_current($rel);
    return $want === 'none' ? $cur === null : $cur === $want;
}
/** Keep the old version of a page: backups/<id>/<ms>.json, newest 30. */
function sync_backup(string $rel, string $file): void {
    if (!preg_match('#^pages/([0-9a-zA-Z-]+)\.json$#', $rel, $m) || !is_file($file)) return;
    $dir = kodex_root() . '/backups/' . $m[1]; if (!is_dir($dir)) @mkdir($dir, 0755, true);
    @copy($file, $dir . '/' . (int)(microtime(true) * 1000) . '.json');
    $all = glob($dir . '/*.json') ?: []; sort($all); foreach (array_slice($all, 0, max(0, count($all) - 30)) as $old) @unlink($old);
}
function sync_lock() { $l = fopen(kodex_lockfile(), 'c'); flock($l, LOCK_EX); return $l; }

if ($op === 'campaigns') sync_json(['ok' => true, 'api' => 1, 'campaigns' => (object)kodex_campaigns()]);
if ($op === 'ping') sync_json(['ok' => true, 'api' => 1, 'campaign' => kodex_ws(), 'name' => kodex_campaigns()[kodex_ws()] ?? '', 'rev' => kodex_rev()]);

if ($op === 'manifest') {
    $root = kodex_root(); $files = [];
    foreach (['codex.json', 'names.json', 'ideas.json', 'timelines.json', 'dcchecks.json', 'lore.json', 'todos.json', 'index.json', 'index.version'] as $r) { $f = "$root/$r"; if (is_file($f)) $files[$r] = ['h' => sync_hash($f, $r), 'z' => filesize($f)]; }
    foreach (['pages', 'synced', 'trash', 'assets'] as $d) {
        if (!is_dir("$root/$d")) continue;
        foreach (scandir("$root/$d") ?: [] as $n) { $rel = "$d/$n"; $f = "$root/$rel"; if ($n[0] === '.' || !is_file($f) || !sync_wanted($rel) || substr($n, -5) === '.part' || substr($n, -4) === '.tmp') continue; $files[$rel] = ['h' => sync_hash($f, $rel), 'z' => filesize($f)]; }
    }
    sync_json(['files' => (object)$files, 'rev' => kodex_rev()]);
}

if ($op === 'get') {
    $rel = (string)($_GET['path'] ?? ''); if (!sync_wanted($rel)) kodex_fail(400, 'bad path');
    $f = kodex_path($rel); if (!is_file($f)) kodex_fail(404, 'no such file');
    header('Content-Type: application/octet-stream'); header('Content-Length: ' . filesize($f)); readfile($f); exit;
}

if ($op === 'begin' || $op === 'done') { $l = sync_lock(); $rev = kodex_rev(true); flock($l, LOCK_UN); sync_json(['ok' => true, 'rev' => $rev]); }

if ($op === 'put' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $rel = (string)($_GET['path'] ?? ''); if (!sync_wanted($rel)) kodex_fail(400, 'bad path: ' . $rel);
    $file = kodex_path($rel); $offset = (int)($_GET['offset'] ?? 0); $total = (int)($_GET['total'] ?? -1);
    $in = fopen('php://input', 'rb'); $part = $file . '.part'; kodex_mkparent($file);
    $l = sync_lock();
    if ($offset === 0 && !sync_if_ok($rel)) { flock($l, LOCK_UN); kodex_fail(409, 'changed on the server'); }
    $out = fopen($part, $offset === 0 ? 'wb' : 'ab'); if (!$out) { flock($l, LOCK_UN); kodex_fail(500, 'cannot write'); }
    if ($offset > 0 && filesize($part) !== $offset) { fclose($out); flock($l, LOCK_UN); kodex_fail(409, 'chunk out of order'); }
    $n = stream_copy_to_stream($in, $out); fclose($out); fclose($in); clearstatcache(true, $part);
    if ($total >= 0 && filesize($part) === $total) {
        if (isset($_GET['sha1']) && strpos($rel, 'assets/') !== 0 && sha1_file($part) !== (string)$_GET['sha1']) { @unlink($part); flock($l, LOCK_UN); kodex_fail(400, 'checksum mismatch – upload again'); }
        sync_backup($rel, $file);
        if (!@rename($part, $file)) { @unlink($file); if (!@rename($part, $file)) { @unlink($part); flock($l, LOCK_UN); kodex_fail(500, 'cannot replace file'); } }
        flock($l, LOCK_UN); sync_json(['ok' => true, 'done' => true, 'h' => sync_hash($file, $rel)]);
    }
    flock($l, LOCK_UN); sync_json(['ok' => true, 'done' => false, 'have' => filesize($part)]);
}

if ($op === 'delete' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $rel = (string)($_GET['path'] ?? ''); if (!sync_wanted($rel) || strpos($rel, 'assets/') === 0) kodex_fail(400, 'bad path');
    $l = sync_lock(); if (!sync_if_ok($rel)) { flock($l, LOCK_UN); kodex_fail(409, 'changed on the server'); }
    $f = kodex_path($rel); if (is_file($f)) { sync_backup($rel, $f); @unlink($f); }
    flock($l, LOCK_UN); sync_json(['ok' => true]);
}
kodex_fail(404, 'unknown operation');
