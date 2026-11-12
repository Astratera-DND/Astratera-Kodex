/** Kodex online: the PHP store + the engine in the browser, against a fake site (login stub) served by php -S. */
const path = require("path"), os = require("os"), fs = require("fs"), cp = require("child_process"), net = require("net");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
try { cp.execSync("php -v", { stdio: "ignore" }); } catch (e) { console.log("php not installed – skipping"); process.exit(0); }
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
(async () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), "codex-online-"));
  cp.execFileSync("node", [path.join(__dirname, "..", "scripts", "pack-online.js"), path.join(site, "pack.zip")], { stdio: "ignore" });
  fs.cpSync(path.join(__dirname, "..", "dist-online", "kodex"), path.join(site, "kodex"), { recursive: true });
  // the fake site: the same pieces the real one has (auth.php with current_user(), a login page)
  fs.writeFileSync(path.join(site, "auth.php"), `<?php session_start(); function current_user(): ?array { if (empty($_SESSION['user_id'])) return null; return ['id' => $_SESSION['user_id'], 'username' => $_SESSION['name'], 'is_admin' => $_SESSION['admin']]; }`);
  fs.writeFileSync(path.join(site, "index.php"), `<?php session_start(); if (isset($_GET['as'])) { $_SESSION['user_id'] = 1; $_SESSION['name'] = $_GET['as']; $_SESSION['admin'] = $_GET['as'] === 'dm' ? 1 : 0; header('Location: ' . ($_GET['next'] ?? '/')); exit; } echo 'LOGIN PAGE';`);
  // an existing campaign, as it would be uploaded by FTP
  const ws = path.join(site, "kodex", "data", "workspace", "Campaign"); fs.mkdirSync(path.join(ws, "pages"), { recursive: true }); fs.mkdirSync(path.join(ws, "assets"), { recursive: true });
  const { Workspace } = require("../src/store"); const seed = fs.mkdtempSync(path.join(os.tmpdir(), "codex-seed-")); const w = new Workspace(seed).init();
  w.savePage({ id: "11111111-1111-4111-8111-111111111111", title: "Zoran the Elder", kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Keeper of the old gate." }] }] } });
  fs.writeFileSync(path.join(seed, "assets", "abc1234567-pic.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
  fs.cpSync(seed, ws, { recursive: true });
  const port = await freePort(); const php = cp.spawn("php", ["-S", "127.0.0.1:" + port, "-t", site], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  const base = `http://127.0.0.1:${port}`;
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 850 } }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  // not logged in -> login page; a player -> refused; the admin -> the app
  await page.goto(base + "/kodex/"); check("not logged in: sent to the site login", (await page.textContent("body")).includes("LOGIN PAGE") && page.url().includes("next="), page.url());
  const noapi = await page.evaluate(async () => (await fetch("/kodex/api.php?op=load")).status); check("the API refuses without a login", noapi === 401, noapi + "");
  await page.goto(base + "/index.php?as=player&next=/kodex/"); check("a normal user is refused", (await page.textContent("body")).includes("only open to the administrator"), await page.textContent("body"));
  await page.goto(base + "/index.php?as=dm&next=/kodex/"); await page.waitForSelector(".cx-home", { timeout: 15000 });
  check("the admin gets the app, loaded from the PHP store", (await page.textContent(".cx-home")).includes("1 pages") || (await page.evaluate(() => window.cx.pages.size)) >= 1, await page.textContent("body"));
  const titles = await page.evaluate(() => [...window.cx.pages.values()].map((p) => p.title)); check("the uploaded page is there", titles.includes("Zoran the Elder"), titles.join());
  // create + edit a page, wait for "Saved", see it on disk
  const id = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", parentId: null, title: "Made online", type: "location", tags: [{ label: "Online" }], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hello from the browser" }] }] } }; const r = await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await r.json(); await window.cx.reloadPages(); return pg.id; });
  await page.waitForFunction(() => /Saved/.test(document.getElementById("kodex-sync").textContent), null, { timeout: 10000 });
  const f = path.join(ws, "pages", id + ".json"); check("a new page is written to the server's data folder", fs.existsSync(f) && /hello from the browser/.test(fs.readFileSync(f, "utf8")), f);
  check("the index on the server knows it", /Made online/.test(fs.readFileSync(path.join(ws, "index.json"), "utf8")), "");
  check("no temp files are left behind", !fs.readdirSync(path.join(ws, "pages")).some((n) => /tmp|part/.test(n)), fs.readdirSync(path.join(ws, "pages")).join());
  // reload: everything comes back
  await page.reload(); await page.waitForSelector(".cx-home"); await page.waitForTimeout(500);
  const t2 = await page.evaluate(() => [...window.cx.pages.values()].map((p) => p.title)); check("after a reload the new page is still there", t2.includes("Made online") && t2.includes("Zoran the Elder"), t2.join());
  // open a page in the editor, type, save
  await page.evaluate((id) => window.codexApp.openPage(id), "11111111-1111-4111-8111-111111111111"); await page.waitForSelector(".cx-prose");
  await page.click(".cx-prose"); await page.keyboard.press("Control+End"); await page.keyboard.type(" And more text."); await page.waitForTimeout(1500);
  await page.waitForFunction(() => /Saved/.test(document.getElementById("kodex-sync").textContent), null, { timeout: 10000 });
  check("typing in the editor is saved on the server", /And more text/.test(fs.readFileSync(path.join(ws, "pages", "11111111-1111-4111-8111-111111111111.json"), "utf8")), "");
  check("…and a backup snapshot of the page was made", fs.existsSync(path.join(ws, "backups")) && fs.readdirSync(path.join(ws, "backups")).length > 0, "");
  // pictures: served by asset.php to the admin only; upload goes to the server
  const pic = await page.evaluate(async () => { const r = await fetch(window.cx.assetUrl("assets/abc1234567-pic.png")); return { s: r.status, t: r.headers.get("content-type") }; }); check("pictures are served to the admin", pic.s === 200 && pic.t === "image/png", JSON.stringify(pic));
  const up = await page.evaluate(async () => { const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)); const r = await window.cxApi.uploadAsset(new File([png], "new pic.png", { type: "image/png" })); return r; }).catch((e) => "ERR " + e.message);
  await page.waitForFunction(() => /Saved/.test(document.getElementById("kodex-sync").textContent), null, { timeout: 10000 }).catch(() => {});
  check("an uploaded picture lands in assets/ on the server", typeof up === "string" && up.startsWith("assets/") && fs.existsSync(path.join(ws, up)), String(up));
  // anonymous access to pictures and data
  const anon = await (await b.newContext()).newPage();
  const a1 = await anon.goto(base + "/kodex/asset.php?f=assets/abc1234567-pic.png"); check("pictures are refused without a login", a1.status() === 401, a1.status() + "");
  check("the data folder is closed to the web by its .htaccess (php -S ignores it; Apache honours it)", /Deny from all/.test(fs.readFileSync(path.join(site, "kodex", "data", ".htaccess"), "utf8")), "");
  // the API refuses bad paths and writes without the token
  const bad = await page.evaluate(async () => { const h = { "Content-Type": "application/json", "X-Kodex-Csrf": window.KODEX_ONLINE.csrf }; const post = (ops) => fetch("api.php?op=batch", { method: "POST", headers: h, body: JSON.stringify({ ops }) }).then((r) => r.status); return { dots: await post([{ o: "w", p: "../evil.json", t: "x" }]), php: await post([{ o: "w", p: "pages/x.php", t: "<?php" }]), hidden: await post([{ o: "w", p: ".htaccess", t: "x" }]), noToken: await fetch("api.php?op=batch", { method: "POST", body: JSON.stringify({ ops: [] }) }).then((r) => r.status) }; });
  check("bad paths (.., .php, dot files) are refused", bad.dots === 400 && bad.php === 400 && bad.hidden === 400, JSON.stringify(bad));
  check("writes without the token are refused", bad.noToken === 403, JSON.stringify(bad));
  // a second tab that holds an older state must not overwrite (rev check)
  const tab2 = await ctx.newPage(); await tab2.goto(base + "/kodex/"); await tab2.waitForFunction(() => window.cx && window.cx.pages && window.cx.pages.size > 0);
  await page.evaluate(async () => { const pg = await (await fetch("/api/page/11111111-1111-4111-8111-111111111111")).json(); pg.title = "Zoran (tab 1)"; await fetch("/api/page/11111111-1111-4111-8111-111111111111", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); });
  await page.waitForFunction(() => /Saved/.test(document.getElementById("kodex-sync").textContent), null, { timeout: 10000 });
  await tab2.evaluate(async () => { const pg = await (await fetch("/api/page/11111111-1111-4111-8111-111111111111")).json(); pg.title = "Zoran (tab 2, stale)"; await fetch("/api/page/11111111-1111-4111-8111-111111111111", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); });
  await tab2.waitForFunction(() => /another tab/.test(document.getElementById("kodex-sync").textContent), null, { timeout: 10000 });
  check("a stale second tab is told to reload and does not overwrite", /Zoran \(tab 1\)/.test(fs.readFileSync(path.join(ws, "pages", "11111111-1111-4111-8111-111111111111.json"), "utf8")), "");
  // several campaigns: a chooser, ?w= picks one, unknown / escaping names are refused
  const ws2 = path.join(site, "kodex", "data", "workspace", "Second Game"); fs.cpSync(seed, ws2, { recursive: true });
  fs.writeFileSync(path.join(ws2, "codex.json"), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(ws2, "codex.json"), "utf8")), name: "The second game" }));
  await page.goto(base + "/kodex/"); const chooser = await page.textContent("body");
  check("with two campaigns /kodex/ shows a chooser", /choose a campaign|Which campaign/i.test(chooser) || /Which campaign/.test(chooser), chooser.slice(0, 200));
  check("…listing both by name", /The second game/.test(chooser) && /Campaign|Test|world/i.test(chooser), chooser.slice(0, 300));
  await page.goto(base + "/kodex/?w=" + encodeURIComponent("Second Game")); await page.waitForFunction(() => window.cx && window.cx.pages && window.cx.pages.size > 0, null, { timeout: 15000 });
  check("?w= opens that campaign", await page.evaluate(() => window.KODEX_ONLINE.ws === "Second Game"), "");
  const sw = await page.evaluate(async () => { const q = (u) => fetch(u).then((r) => r.status); return { none: await q("api.php?op=load"), evil: await q("api.php?op=load&w=" + encodeURIComponent("../..")), ghost: await q("api.php?op=load&w=Nope"), ok: await q("api.php?op=load&w=" + encodeURIComponent("Second Game")) }; });
  check("API calls need a valid campaign", sw.none === 400 && sw.evil === 400 && sw.ghost === 400 && sw.ok === 200, JSON.stringify(sw));
  await page.evaluate(async () => { const pg = await (await fetch("/api/page/11111111-1111-4111-8111-111111111111")).json(); pg.title = "Zoran of the second game"; await fetch("/api/page/11111111-1111-4111-8111-111111111111", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); });
  await page.waitForFunction(() => /Saved/.test(document.getElementById("kodex-sync").textContent), null, { timeout: 10000 });
  check("saving goes to the chosen campaign only", /second game/.test(fs.readFileSync(path.join(ws2, "pages", "11111111-1111-4111-8111-111111111111.json"), "utf8")) && /tab 1/.test(fs.readFileSync(path.join(ws, "pages", "11111111-1111-4111-8111-111111111111.json"), "utf8")), "");
  const pic2 = await page.evaluate(async () => (await fetch(window.KODEX_ONLINE.assets + "assets/abc1234567-pic.png")).status); check("pictures are served per campaign", pic2 === 200, pic2 + "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); php.kill(); fs.rmSync(site, { recursive: true, force: true }); fs.rmSync(seed, { recursive: true, force: true });
  if (failed) { console.log("\n" + failed + " online check(s) FAILED"); process.exit(1); }
  console.log("\nall online checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
