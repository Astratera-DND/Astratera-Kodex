/** Kurator opens a page: an already open tab is only switched to (normal opening in Kodex still makes new tabs). The Timeline page remembers its last state (timeline, Lanes / List, zoom) for a new window. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-vmem-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (title) => page.evaluate(async (title) => { const pg = { id: crypto.randomUUID(), kind: "page", title, type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, title);
  const A = await mk("Alpha"), B = await mk("Beta"), C = await mk("Gamma");
  await page.evaluate(() => window.cx.reloadPages());
  const tabsOf = () => page.evaluate(() => window.codexApp.tabs.map((t) => t.hist[t.i]));
  const here = () => page.evaluate(() => window.codexApp.view && window.codexApp.view.id);
  const wait = async (id) => { for (let i = 0; i < 40; i++) { if ((await here()) === id) return true; await page.waitForTimeout(50); } return false; };
  await page.evaluate((id) => window.codexApp.openPage(id), A); await wait(A);
  await page.evaluate((id) => window.codexApp.openPage(id, { newTab: true }), B); await wait(B);
  check("two tabs: Alpha, Beta", JSON.stringify(await tabsOf()) === JSON.stringify([A, B]), JSON.stringify(await tabsOf()));
  // Kurator asks for Alpha in a new tab
  await page.evaluate((id) => window.codexApp.openLink(id, "", { newTab: true }), A);
  check("an open page is not opened twice: no new tab", (await tabsOf()).length === 2, JSON.stringify(await tabsOf()));
  check("…the tab that has it is shown", await wait(A), "showing " + (await here()));
  await page.evaluate((id) => window.codexApp.openLink(id, "", { newTab: true }), A);
  check("asking again changes nothing", (await tabsOf()).length === 2 && (await here()) === A, "");
  await page.evaluate((id) => window.codexApp.openLink(id, "", { newTab: true }), C);
  check("a page that is not open gets its new tab", JSON.stringify(await tabsOf()).includes(C) && (await tabsOf()).length === 3, JSON.stringify(await tabsOf()));
  await page.evaluate((id) => window.codexApp.openLink(id, "", { newTab: true }), B);
  check("Beta is found in its tab too", (await tabsOf()).length === 3 && (await wait(B)), JSON.stringify(await tabsOf()));
  await page.evaluate((id) => window.codexApp.openPage(id, { newTab: true }), A);
  check("inside Kodex the same page can still be opened again in a new tab", (await tabsOf()).filter((x) => x === A).length === 2, JSON.stringify(await tabsOf()));

  // timeline page: state is remembered for a new window
  await page.evaluate(() => window.codexApp.openPage("timeline")); await page.waitForSelector(".cx-tlv-tab[data-tl]");
  const tls = await page.$$eval(".cx-tlv-tab[data-tl]", (l) => l.map((e) => e.dataset.tl)); const hist = await page.evaluate(() => window.cx.tl.timelines.find((t) => t.scale !== "ordinal").id);
  await page.evaluate(async (id) => { const tl = window.cx.timeline(id); const tr = tl.tracks[0] && tl.tracks[0].id; for (const [t, at] of [["Old", -400], ["Mid", -100], ["New", 0]]) await window.cx.saveEvent({ timeline: id, track: tr, title: t, at, pages: [], kinds: ["normal"] }); await window.cx.refreshTimelines(); }, hist);
  await page.evaluate(() => window.codexApp.openPage("home")); await page.waitForTimeout(150); await page.evaluate(() => window.codexApp.openPage("timeline")); await page.waitForSelector(".cx-tlv-tab[data-tl]");
  await page.click(`.cx-tlv-tab[data-tl="${hist}"]`); await page.waitForTimeout(250);
  const width = (p) => p.$eval(".cx-tl-scroll", (e) => e.scrollWidth).catch(() => -1);
  const w0 = await width(page); await page.click('[data-z="in"]'); await page.waitForTimeout(150); await page.click('[data-z="in"]'); await page.waitForTimeout(250);
  const w1 = await width(page); check("zooming in widens the timeline", w1 > w0, w0 + " -> " + w1);
  const win2 = await ctx.newPage(); win2.on("pageerror", (e) => errs.push(e.message)); await win2.goto(`http://127.0.0.1:${port}/?token=t&fresh=1&win=2`); await win2.waitForSelector(".cx-home");
  await win2.evaluate(() => window.codexApp.openPage("timeline")); await win2.waitForSelector(".cx-tlv-tab[data-tl]"); await win2.waitForTimeout(300);
  check("a new window shows the timeline that was last selected", (await win2.$eval(".cx-tlv-tab.is-on[data-tl]", (e) => e.dataset.tl)) === hist, "");
  check("…with the zoom it had", (await width(win2)) === w1, w1 + " vs " + (await width(win2)));
  await page.click('[data-mode="list"]'); await page.waitForTimeout(250);
  const win3 = await ctx.newPage(); win3.on("pageerror", (e) => errs.push(e.message)); await win3.goto(`http://127.0.0.1:${port}/?token=t&fresh=1&win=3`); await win3.waitForSelector(".cx-home");
  await win3.evaluate(() => window.codexApp.openPage("timeline")); await win3.waitForSelector(".cx-tlv-tab[data-tl]"); await win3.waitForTimeout(300);
  check("…and Lanes / List as it was left", await win3.$eval('[data-mode="list"]', (e) => e.classList.contains("is-on")), "");
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all ok"); process.exit(failed ? 1 : 0);
})();
