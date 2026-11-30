/** v0.43: Alt+K opens the concept search, Alt+K again switches to Culture lore; Enter opens the lore in the side panel (like a concept). */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-lsearch-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const folk = await mk({ title: "Die Aurelier", type: "folk", doc: { type: "doc", content: [{ type: "toggle", attrs: { open: true, role: "culture", level: 0 }, content: [P("Culture"), P("Die Toten werden dem Wind übergeben."), P("Sie lieben Musik.")] }] } });
  const other = await mk({ title: "Startseite", type: "page" });
  await page.evaluate(async () => { await window.cx.reloadPages(); }); 
  await page.evaluate(async (folk) => { await fetch("/api/lore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Wind burial", text: "Die Toten werden dem Wind übergeben.", page: folk, quote: "Die Toten werden dem Wind übergeben." }) }); await window.cx.refreshLore({ full: true }); }, folk);
  await page.evaluate((id) => window.codexApp.openPage(id), other); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  await page.keyboard.press("Alt+k"); await page.waitForSelector(".cx-search-input");
  const on = () => page.$eval(".cx-search-scopes .is-on", (n) => n.textContent);
  check("Alt+K opens the search on Concepts", (await on()) === "Concepts", await on());
  await page.keyboard.press("Alt+k"); await page.waitForTimeout(500);
  check("Alt+K again switches to Culture lore", (await on()) === "Culture lore", await on());
  check("the lore is listed (marked entry and Culture section) with its source", (await page.$$(".cx-search-item")).length >= 2 && /Wind burial/.test(await page.textContent(".cx-search-list")), await page.textContent(".cx-search-list"));
  await page.keyboard.type("musik"); await page.waitForTimeout(500);
  check("typing searches the lore text", (await page.$$(".cx-search-item")).length === 1 && /Culture/.test(await page.textContent(".cx-search-list")), await page.textContent(".cx-search-list"));
  await page.fill(".cx-search-input", "wind"); await page.waitForTimeout(500);
  await page.keyboard.press("Alt+k"); await page.waitForTimeout(300);
  check("Alt+K once more goes back to Concepts", (await on()) === "Concepts", await on());
  await page.keyboard.press("Alt+k"); await page.waitForTimeout(400); await page.fill(".cx-search-input", "wind"); await page.waitForTimeout(500);
  await page.keyboard.press("Enter"); await page.waitForSelector(".cx-lore-peek", { timeout: 4000 });
  check("Enter opens the lore in the side panel; the page you are on stays", /Wind burial/.test(await page.textContent(".cx-lore-peek h2")) && /Die Toten/.test(await page.textContent(".cx-lore-peek-t")) && (await page.evaluate(() => window.codexApp.view && window.codexApp.view.id)) === other, "");
  await page.click("#peek-full"); await page.waitForSelector(".cx-lore-card"); await page.waitForTimeout(300);
  check("“Open in Lore” shows the Lore page", /Wind burial/.test(await page.textContent(".cx-lore-body")), "");
  // lore page: every page group has its own colour, neighbours differ
  const cols = await page.$$eval(".cx-lore-page", (n) => n.map((x) => x.dataset.c));
  check("every page group on the Lore page has a colour", cols.length >= 1 && cols.every(Boolean), cols.join());
  // Ctrl+K finds type overview pages
  await page.keyboard.press("Escape"); await page.evaluate((id) => window.codexApp.openPage(id), other); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);
  await page.keyboard.press("Control+k"); await page.waitForSelector(".cx-search-input"); await page.keyboard.type("folk"); await page.waitForTimeout(600);
  const rows = await page.$$eval(".cx-search-item", (n) => n.map((x) => x.textContent));
  check("Ctrl+K lists the type page first (“Folk pages · Type”)", /Folk pages/.test(rows[0] || "") && /Type/.test(rows[0] || ""), rows.join(" | "));
  await page.keyboard.press("Enter"); await page.waitForTimeout(600);
  check("Enter opens the type overview", /^Folk/.test(await page.evaluate(() => document.title)), await page.evaluate(() => document.title));
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); console.log(failed ? failed + " failed" : "lore search ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
