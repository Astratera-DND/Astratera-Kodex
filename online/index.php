<?php
/** Kodex online – the app page. Not logged in → the site's login, then back here. Only admins get in.
 *  data/workspace/<Campaign>/codex.json …  – every folder with a codex.json is a campaign (one campaign opens directly, several get a chooser). */
require_once __DIR__ . '/_lib.php';
if (!current_user()) { header('Location: ' . $KODEX['login'] . '?next=' . urlencode($_SERVER['REQUEST_URI'])); exit; }
if (!kodex_user()) { http_response_code(403); exit('Kodex is only open to the administrator.'); }
$camps = kodex_campaigns();
$h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
$page = function (string $title, string $body) use ($h) {
    header('Content-Type: text/html; charset=utf-8'); header('Cache-Control: no-store');
    echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' . $h($title) . '</title>'
       . '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#191919;color:#e6e6e6;font:15px ui-sans-serif,system-ui,sans-serif}main{width:min(480px,92vw)}h1{font-size:22px;font-weight:600;margin:0 0 6px}p{color:#999;line-height:1.5}'
       . 'a.c{display:block;margin:8px 0;padding:14px 16px;border:1px solid #333;border-radius:8px;color:#e6e6e6;text-decoration:none;background:#222}a.c:hover{border-color:#2eaadc;background:#262c30}a.c small{display:block;color:#888;margin-top:3px}code{background:#262626;padding:1px 5px;border-radius:4px}</style></head><body><main>' . $body . '</main></body></html>';
    exit;
};
if (!$camps) {
    http_response_code(404);
    $page('Kodex', '<h1>No campaign found</h1><p>Kodex looks for a folder with a <code>codex.json</code> inside <code>' . $h(str_replace(dirname(__DIR__), '…', kodex_base())) . '</code>, for example <code>workspace/Campaign/codex.json</code>.</p>');
}
$ws = kodex_ws();
if ($ws === null) { // several campaigns (or an unknown name): choose
    $rows = '';
    foreach ($camps as $dir => $name) $rows .= '<a class="c" href="?w=' . rawurlencode($dir) . '">' . $h($name) . ($name !== $dir && $dir !== '' ? '<small>' . $h($dir) . '</small>' : '') . '</a>';
    $page('Kodex – choose a campaign', '<h1>Astratera Kodex</h1><p>Which campaign do you want to open?</p>' . $rows);
}
$html = file_get_contents(__DIR__ . '/app/index.html');
$q = 'w=' . rawurlencode($ws);
$cfg = json_encode(['api' => 'api.php', 'ws' => $ws, 'assets' => 'asset.php?' . $q . '&f=', 'csrf' => kodex_csrf(), 'login' => $KODEX['login'], 'bundle' => 'app/dist/bundle.js', 'campaigns' => count($camps), 'name' => $camps[$ws]], JSON_UNESCAPED_SLASHES);
$html = str_replace('<!--KODEX_ONLINE-->', '<script>window.KODEX_ONLINE=' . $cfg . ';</script>', $html);
header('Content-Type: text/html; charset=utf-8'); header('Cache-Control: no-store');
echo $html;
