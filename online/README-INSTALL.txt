KODEX ONLINE – install (stage 1)
================================
1. Upload the whole "kodex" folder next to your site's auth.php (so: yoursite.de/kodex/).
2. Upload your campaign folder(s) INTO kodex/data/workspace/ – e.g. kodex/data/workspace/Campaign/ (with codex.json,
   pages/, assets/, backups/ … inside). Every folder that contains a codex.json is one campaign; with several, Kodex
   shows a chooser (and the workspace button has "Switch campaign…"). With exactly one it opens directly.
   (Putting codex.json straight into data/workspace/ still works as a single campaign.)
   FTP in binary mode; the 500 MB of pictures can take a while.
3. Open https://yoursite.de/kodex/ – you are sent to the normal login and back. Only users with is_admin = 1 get in
   (change that in kodex-config.php, see kodex-config.sample.php).
4. Work in the browser. Every change is saved to the server a moment later (bottom right: "Saving… / Saved").

Notes
- Do not use the desktop app and the website on the same data at the same time yet: the last save wins.
  (Two-way sync comes in the next version.) Keep your local workspace as it is; this is a copy.
- Pictures are only served to logged-in admins. The data folder cannot be opened directly from the web.
- Needs PHP 7.4 or newer. No database is used.
- If something fails, the page now shows the reason instead of a bare "500".

Sync with the desktop app (v0.24)
---------------------------------
- sync.php is the endpoint of the desktop app. It is protected by a key: add  'sync_key' => '...',  to kodex-config.php
  (copy kodex-config.sample.php to kodex-config.php first if you have none). The desktop app generates the key for you:
  Kodex desktop > Settings > Online sync > Generate key.
- Without a sync_key sync stays switched off. The key is not your site password and is only used for sync.
