/** Online sync in the desktop UI: Settings › Online sync, the sidebar badge, the start-up notice and the Sync dialog (against online/sync.php on php -S). */
const path = require("path"), os = require("os"), fs = require("fs"), cp = require("child_process"), net = require("net");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
try { cp.execSync("php -v", { stdio: "ignore" }); } catch (e) { console.log("php not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { Workspace } = require("../src/store");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const KEY = "ui-sync-key-" + "x".repeat(14);
(async () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), "codex-syncui-")); fs.cpSync(path.join(__dirname, "..", "online"), path.join(site, "kodex"), { recursive: true });
  fs.writeFileSync(path.join(site, "auth.php"), `<?php session_start(); function current_user(): ?array { return null; }`); fs.writeFileSync(path.join(site, "kodex", "kodex-config.php"), `<?php return ['sync_key' => '${KEY}'];`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-syncui-ws-")); const ws = new Workspace(dir).init("UI world");
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const mk = (w, id, title) => w.savePage({ id, kind: "page", parentId: null, type: "npc", title, tags: [], props: [], relations: [], doc: { type: "doc", content: [P(title)] } });
  mk(ws, "11111111-1111-4111-8111-111111111111", "Shared page");
  const server = path.join(site, "kodex", "data", "workspace", "My Campaign"); fs.cpSync(dir, server, { recursive: true });
  const port = await freePort(); const php = cp.spawn("php", ["-S", "127.0.0.1:" + port, "-t", site], { stdio: "ignore" }); await new Promise((r) => setTimeout(r, 800));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const aport = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 850 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  try {
    await page.goto(`http://127.0.0.1:${aport}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForSelector("[data-sync]");
    check("the sidebar has an Online sync entry that says it is not set up", /set up/.test(await page.textContent("[data-sync]")), await page.textContent("[data-sync]"));
    // settings
    await page.click("[data-settings]"); await page.click('[data-tab="sync"]'); await page.waitForSelector("[data-url]");
    await page.fill("[data-url]", `http://127.0.0.1:${port}/kodex/`); await page.fill("[data-key]", "not-the-right-key-not-the-right"); await page.click("[data-test]"); await page.waitForSelector(".cx-sync-err");
    check("a wrong key says so", /did not accept the sync key/.test(await page.textContent("[data-testout]")), await page.textContent("[data-testout]"));
    await page.fill("[data-key]", KEY); await page.click("[data-test]"); await page.waitForSelector("[data-testout] .cx-sync-ok");
    check("the connection test succeeds and picks the only campaign", /Connected/.test(await page.textContent("[data-testout]")) && await page.inputValue("[data-camp]") === "My Campaign", await page.textContent("[data-testout]") + await page.inputValue("[data-camp]"));
    check("the key is never sent back to the page", !(await page.evaluate(async () => JSON.stringify(await (await fetch("/api/sync")).json()))).includes("ui-sync-key"), "");
    await page.keyboard.press("Escape"); await page.waitForTimeout(300);
    await page.waitForFunction(() => /✓/.test(document.querySelector("[data-sync]").textContent), null, { timeout: 15000 });
    check("the badge shows ✓ when both sides agree", true, "");

    // changes on both sides, then a restart of the app: a notice appears
    await page.evaluate(async () => { await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: "22222222-2222-4222-8222-222222222222", title: "Made here", kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "from the desktop" }] }] } }) }); });
    mk(new Workspace(server), "33333333-3333-4333-8333-333333333333", "Made on the web"); fs.rmSync(path.join(server, "index.json"), { force: true }); fs.rmSync(path.join(server, "index.version"), { force: true });
    await page.reload(); await page.waitForSelector(".cx-toast", { timeout: 15000 });
    const toast = await page.textContent(".cx-toast"); check("at start-up a notice tells what is waiting", /1 changed here/.test(toast) && /1 changed on the server/.test(toast), toast);
    check("…and the badge counts it", /2/.test(await page.textContent("[data-sync]")), await page.textContent("[data-sync]"));
    await page.click(".cx-toast-btn"); await page.waitForSelector(".cx-sync");
    await page.waitForFunction(() => /changed here/.test(document.querySelector(".cx-sync-body").textContent), null, { timeout: 15000 });
    const dlg = await page.textContent(".cx-sync-body"); check("the dialog lists what will happen", /changed here/.test(dlg) && /on the server/.test(dlg), dlg);
    await page.waitForSelector(".cx-chg-i", { timeout: 15000 });
    const titles = await page.$$eval(".cx-chg-t", (e) => e.map((x) => x.textContent)); check("every change is listed by page name", titles.some((t) => /Made here/.test(t)) && titles.some((t) => /Made on the web/.test(t)), titles.join("|"));
    await page.click('.cx-chg-i[data-path$="33333333-3333-4333-8333-333333333333.json"] .cx-chg-h'); await page.waitForSelector(".cx-chg-d:not([hidden]) .cx-dl.is-add", { timeout: 10000 });
    const dtxt = await page.textContent(".cx-chg-d:not([hidden])"); check("clicking a change shows what is in it", /Made on the web/.test(dtxt) && /New on the server/.test(dtxt), dtxt);
    // tick the page made on the web away (the server's change is discarded) and see that the button says so; untick again → normal
    const rowSel = '.cx-chg-i[data-path$="33333333-3333-4333-8333-333333333333.json"]';
    await page.check(rowSel + " .cx-chg-x"); check("ticking a change to discard marks the row and the button", /discard 1/.test(await page.textContent("[data-go]")) && await page.$eval(rowSel, (e) => e.classList.contains("is-discard")), await page.textContent("[data-go]"));
    await page.uncheck(rowSel + " .cx-chg-x"); check("unticking goes back to a normal sync", (await page.textContent("[data-go]")).trim() === "Sync now", await page.textContent("[data-go]"));
    await page.click('[data-all="there"]'); check("'Tick all' ticks every change of the group", await page.$$eval('.cx-chg-i[data-group="there"] .cx-chg-x:checked', (e) => e.length) === 1, "");
    await page.click('[data-none="there"]');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    await page.click(".cx-sync [data-go]"); await page.waitForFunction(() => /Sync done/.test(document.body.textContent), null, { timeout: 30000 }).catch(() => {});
    await page.waitForSelector(".cx-home", { timeout: 15000 }); await page.waitForTimeout(1200); // it reloads after fetching
    check("the page made here is on the server", fs.existsSync(path.join(server, "pages", "22222222-2222-4222-8222-222222222222.json")), "");
    check("the page made on the web is here", fs.existsSync(path.join(dir, "pages", "33333333-3333-4333-8333-333333333333.json")) && (await page.evaluate(() => [...window.cx.pages.values()].some((p) => p.title === "Made on the web"))), "");
    check("a notice says what was done after the reload", /Sync done/.test(await page.textContent(".cx-toast").catch(() => "")), await page.textContent(".cx-toast").catch(() => "none"));
    await page.waitForFunction(() => /✓/.test(document.querySelector("[data-sync]").textContent), null, { timeout: 15000 });
    check("afterwards the badge is ✓ again", true, "");
    // the server goes away: the dialog explains
    php.kill(); await new Promise((r) => setTimeout(r, 400)); await page.click("[data-sync]"); await page.waitForSelector(".cx-sync-err", { timeout: 20000 });
    check("an unreachable server is explained, not hidden", /Can't reach the server/.test(await page.textContent(".cx-sync-err")), await page.textContent(".cx-sync-err"));
    check("no page errors", errs.length === 0, errs.join(" | "));
  } finally { await b.close(); await srv.close(); php.kill(); fs.rmSync(site, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(failed ? `\n${failed} failed` : "\nsync ui ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
