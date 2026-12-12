/** Ctrl+K also finds the pages of the sidebar (Timeline, Atlas, Culture lore, Concepts, To-do …) and Settings, so you can go anywhere without the side panel. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-snav-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (title) => page.evaluate(async (title) => { const pg = { id: crypto.randomUUID(), kind: "page", title, type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, title);
  const cur = await mk("Start here"); await mk("Timeline of the fall"); await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage(id), cur); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);
  const search = async (q) => { await page.keyboard.press("Control+k"); await page.waitForSelector(".cx-search-input"); await page.keyboard.type(q); await page.waitForTimeout(450); return page.$$eval(".cx-search-item", (l) => l.map((e) => e.querySelector(".cx-search-title").textContent + "|" + (e.querySelector(".cx-tag") || { textContent: "" }).textContent)); };
  const here = () => page.evaluate(() => { const t = window.codexApp.tabs; return window.codexApp.tabs.map((x) => x.hist[x.i]); });
  const goes = [["timeline", "Timeline", "timeline"], ["atlas", "Atlas", "atlas"], ["culture", "Culture lore", "lore"], ["to-do", "To-do", "todo"], ["ideas", "Ideas", "ideas"], ["synced", "Synced blocks", "synced"], ["dc", "DC checks", "dcchecks"], ["battle", "Battle", "encounters:battle"], ["trash", "Trash", "trash"], ["names", "NPC names", "names"], ["home", "Home", "home"]];
  for (const [q, title, route] of goes) {
    const r = await search(q); check(`“${q}” lists ${title} as a place to go`, r.includes(title + "|Go to"), JSON.stringify(r.slice(0, 5)));
    if (q === "timeline") check("…before the page that happens to have the word in its name", r.indexOf("Timeline|Go to") < r.findIndex((x) => x.startsWith("Timeline of the fall")), JSON.stringify(r));
    const i = r.indexOf(title + "|Go to"); for (let k = 0; k < i; k++) await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
    check(`Enter on it opens ${route}`, (await here())[0] === route || (route === "timeline" && /^timeline(:|$)/.test((await here())[0])), JSON.stringify(await here()));
    await page.evaluate((id) => window.codexApp.openPage(id), cur); await page.waitForTimeout(250);
  }
  const r2 = await search("traveling"); check("a related word finds it (traveling → Traveling · Library)", r2.some((x) => x.startsWith("Traveling")), JSON.stringify(r2)); await page.keyboard.press("Escape");
  const r3 = await search("settings"); check("Settings is found", r3.includes("Settings|Go to"), JSON.stringify(r3));
  const i3 = r3.indexOf("Settings|Go to"); for (let k = 0; k < i3; k++) await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  check("Enter opens the settings dialog", await page.isVisible(".cx-settings"), ""); await page.keyboard.press("Escape"); await page.waitForTimeout(200);
  await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Salt economy", type: "concept", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); });
  const r5 = await search("concepts"); check("Concepts is listed once (the type row and the sidebar page are the same place)", r5.filter((x) => x.startsWith("Concepts|")).length === 1, JSON.stringify(r5)); await page.keyboard.press("Escape");
  const r4 = await search("zzzz"); check("something unrelated lists no place", !r4.some((x) => x.endsWith("|Go to")), JSON.stringify(r4)); await page.keyboard.press("Escape");
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all ok"); process.exit(failed ? 1 : 0);
})();
