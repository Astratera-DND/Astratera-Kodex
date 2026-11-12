<?php
/**
 * Kodex online – shared helpers (login check, safe paths, data folder).
 * Uses the login of the main site (auth.php, same session as the other pages) and lets ONLY admins in.
 */
// Where the site's auth.php lives. Normally one level above this folder; kodex-config.php can override.
$cfgFile = __DIR__ . '/kodex-config.php';
$KODEX = ['auth' => dirname(__DIR__) . '/auth.php', 'data' => __DIR__ . '/data/workspace', 'login' => '/index.php', 'allow_users' => []];
if (is_file($cfgFile)) { $KODEX = array_merge($KODEX, (array)include $cfgFile); }

// A broken server setting should say what is wrong instead of a bare "500"
if (!headers_sent()) { @ini_set('display_errors', '0'); }
@ini_set('memory_limit', '512M'); @set_time_limit(120);
set_exception_handler(function ($e) {
    http_response_code(500); header('Content-Type: application/json');
    echo json_encode(['error' => 'server error: ' . $e->getMessage() . ' (' . basename($e->getFile()) . ':' . $e->getLine() . ')']); exit;
});
register_shutdown_function(function () {
    $e = error_get_last();
    if ($e && in_array($e['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true) && !headers_sent()) {
        http_response_code(500); header('Content-Type: application/json');
        echo json_encode(['error' => 'server error: ' . $e['message'] . ' (' . basename($e['file']) . ':' . $e['line'] . ')']);
    }
});
if (!is_file($KODEX['auth'])) { http_response_code(500); header('Content-Type: text/plain'); exit('Kodex: auth.php not found at ' . $KODEX['auth'] . ' – put the kodex folder next to auth.php or set "auth" in kodex-config.php'); }
require_once $KODEX['auth'];   // starts the session, gives current_user()

function kodex_user(): ?array {
    global $KODEX;
    $u = current_user();
    if (!$u) return null;
    $allowed = $KODEX['allow_users'];
    if ($allowed) return in_array($u['username'], $allowed, true) ? $u : null;
    return !empty($u['is_admin']) ? $u : null;
}
function kodex_csrf(): string {
    if (empty($_SESSION['kodex_csrf'])) $_SESSION['kodex_csrf'] = bin2hex(random_bytes(16));
    return $_SESSION['kodex_csrf'];
}
function kodex_fail(int $code, string $msg): void {
    http_response_code($code); header('Content-Type: application/json'); echo json_encode(['error' => $msg]); exit;
}
function kodex_require_api(bool $write): void {
    if (!kodex_user()) kodex_fail(401, 'not logged in');
    if ($write) {
        $h = $_SERVER['HTTP_X_KODEX_CSRF'] ?? '';
        if (!hash_equals(kodex_csrf(), $h)) kodex_fail(403, 'bad token – reload the page');
    }
}
/** The base folder (data/workspace). Every sub folder with a codex.json is one campaign; a codex.json directly in it = a single campaign. */
function kodex_base(): string {
    global $KODEX;
    if (!is_dir($KODEX['data'])) @mkdir($KODEX['data'], 0755, true);
    return rtrim($KODEX['data'], '/');
}
/** [folderName => displayName] of the campaigns on the server ('' = the base folder itself). */
function kodex_campaigns(): array {
    $base = kodex_base(); $out = [];
    if (is_file($base . '/codex.json')) $out[''] = kodex_name($base, basename($base));
    foreach (@scandir($base) ?: [] as $d) {
        if ($d === '' || $d[0] === '.' || !is_dir("$base/$d") || !is_file("$base/$d/codex.json")) continue;
        if (!preg_match('/^[A-Za-z0-9_\-\.\(\)\+ ]+$/', $d)) continue;
        $out[$d] = kodex_name("$base/$d", $d);
    }
    return $out;
}
function kodex_name(string $dir, string $fallback): string {
    $j = json_decode((string)@file_get_contents($dir . '/codex.json'), true);
    return is_array($j) && !empty($j['name']) ? (string)$j['name'] : $fallback;
}
/** The campaign this request works on: ?w=Folder (checked against the real list), else the only one. */
function kodex_ws(): ?string {
    static $ws = false;
    if ($ws !== false) return $ws;
    $all = kodex_campaigns(); $want = (string)($_GET['w'] ?? '');
    if ($want !== '' || isset($_GET['w'])) { $ws = array_key_exists($want, $all) ? $want : null; return $ws; }
    $ws = count($all) === 1 ? (string)array_key_first($all) : null;
    return $ws;
}
function kodex_root(): string {
    $ws = kodex_ws();
    if ($ws === null) kodex_fail(400, 'no campaign selected');
    return $ws === '' ? kodex_base() : kodex_base() . '/' . $ws;
}
/** A workspace-relative path, or null when it could leave the workspace / hide code. */
function kodex_path(string $rel): ?string {
    if ($rel === '' || strlen($rel) > 300 || strpos($rel, "\0") !== false) return null;
    foreach (explode('/', $rel) as $seg) {
        if ($seg === '' || $seg === '.' || $seg === '..' || $seg[0] === '.') return null;
        if (!preg_match('/^[A-Za-z0-9_\-\.\(\)\+ ]+$/', $seg)) return null;
    }
    $ext = strtolower(pathinfo($rel, PATHINFO_EXTENSION));
    $ok = ['json', 'tmp', 'txt', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'mp3', 'ogg', 'wav', 'm4a', 'flac', 'mp4', 'webm', 'pdf', 'ready', 'part', 'done', 'error', 'version', 'md'];
    if ($ext !== '' && !in_array($ext, $ok, true)) return null;
    if ($ext === '' && strpos(basename($rel), '.') !== false) return null;
    return kodex_root() . '/' . $rel;
}
function kodex_mkparent(string $file): void { $d = dirname($file); if (!is_dir($d)) @mkdir($d, 0755, true); }
/** A counter that goes up with every saved batch. */
function kodex_lockfile(): string { return kodex_root() . '/.lock'; }
function kodex_rev(bool $bump = false): int {
    $f = kodex_root() . '/.rev';
    $n = is_file($f) ? (int)file_get_contents($f) : 0;
    if ($bump) { $n++; file_put_contents($f, (string)$n, LOCK_EX); }
    return $n;
}

/** Sync (desktop <-> server): a shared key from kodex-config.php ('sync_key'), sent as X-Kodex-Key. Not tied to the site login (the desktop app has none). */
function kodex_sync_auth(): void {
    global $KODEX;
    $key = (string)($KODEX['sync_key'] ?? '');
    if (strlen($key) < 20) kodex_fail(403, "sync is switched off – put a 'sync_key' (20+ characters) into kodex-config.php");
    $got = (string)($_SERVER['HTTP_X_KODEX_KEY'] ?? '');
    if (!hash_equals($key, $got)) { // lengths (never the key) tell the desktop app whether the header arrived at all and whether the pasted key has stray characters
        usleep(800000); http_response_code(401); header('Content-Type: application/json');
        echo json_encode(['error' => 'wrong sync key', 'received' => strlen($got), 'expected' => strlen($key)]); exit;
    }
}
