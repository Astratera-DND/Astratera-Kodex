/** Alt+E searches timeline events from anywhere; on the Timeline page Ctrl+K and Ctrl+F start at the events and a second press goes to everything. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sek-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const id = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Plain page", type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); const tl = window.cx.tl.timelines[0]; await window.cx.saveEvent({ timeline: tl.id, track: tl.tracks[0].id, title: "The Rift opens", at: 1, pages: [], kinds: ["normal"] }); return pg.id; });
  const on = () => page.$eval(".cx-search-scopes .is-on", (n) => n.textContent);
  const open = async (key) => { await page.keyboard.press(key); await page.waitForSelector(".cx-search-input"); await page.waitForTimeout(250); };
  const close = async () => { await page.keyboard.press("Escape"); await page.waitForTimeout(150); };
  await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);
  await open("Alt+e"); check("Alt+E opens the search on Timeline events", (await on()) === "Timeline events", await on());
  check("…and lists the events", /The Rift opens/.test(await page.textContent(".cx-search-list")), await page.textContent(".cx-search-list"));
  await page.keyboard.press("Alt+e"); await page.waitForTimeout(250); check("Alt+E again goes to Everything", (await on()) === "Everything", await on());
  await page.keyboard.press("Alt+e"); await page.waitForTimeout(250); check("…and back to events", (await on()) === "Timeline events", await on()); await close();
  await open("Control+k"); check("on a normal page Ctrl+K still starts wide (not events)", (await on()) !== "Timeline events", await on()); await close();
  await page.evaluate(() => window.codexApp.openPage("timeline")); await page.waitForSelector(".cx-tlv-tab[data-tl]"); await page.waitForTimeout(300);
  await open("Control+k"); check("on the Timeline page Ctrl+K starts at Timeline events", (await on()) === "Timeline events", await on());
  await page.keyboard.press("Control+k"); await page.waitForTimeout(250); check("Ctrl+K again shifts to Everything", (await on()) === "Everything", await on());
  await page.keyboard.press("Control+k"); await page.waitForTimeout(250); check("…and once more back to events", (await on()) === "Timeline events", await on()); await close();
  await open("Control+f"); check("Ctrl+F on the Timeline page searches its events", (await on()) === "Timeline events", await on());
  await page.keyboard.press("Control+f"); await page.waitForTimeout(250); check("Ctrl+F again goes to Everything", (await on()) === "Everything", await on()); await close();
  await page.keyboard.press("Alt+e"); await page.waitForSelector(".cx-search-input"); await page.waitForTimeout(250); check("Alt+E works on the Timeline page too", (await on()) === "Timeline events", await on()); await close();
  const sc = await page.evaluate(() => window.codexApp && true); check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all ok"); process.exit(failed ? 1 : 0);
})();
