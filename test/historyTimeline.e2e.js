/** History section → right-click on marked text → "Add to timeline…": years read, point / range confirmed, events appear only with "Show history entries", grouped by page type. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-histtl-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
  const TEXT = "Vor 300 Jahren fiel der Riss vom Himmel. Der große Krieg dauerte 200-300 Jahre.";
  const id = await page.evaluate(async (doc) => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Die Aurelier", type: "folk", parentId: null, tags: [], props: [], relations: [], doc }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; },
    { type: "doc", content: [sec("history", "History", P(TEXT)), sec("culture", "Culture", P("Sie ehren die Toten."))] });
  await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(600);
  const menu = async (para) => page.evaluate((para) => { const ed = window.codexApp.view.editor; let from = 0, to = 0; ed.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent.startsWith(para)) { from = pos + 1; to = pos + 1 + n.content.size; } }); ed.commands.setTextSelection({ from, to }); const r = ed.view.coordsAtPos(from); const el = ed.view.domAtPos(from).node; (el.nodeType === 3 ? el.parentElement : el).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 })); }, para);
  await menu("Vor 300"); await page.waitForSelector(".cx-menu-item");
  const labels = await page.$$eval(".cx-menu-title", (e) => e.map((x) => x.textContent)); check("History sections get an 'Add to timeline' item", labels.some((l) => /Add to timeline/.test(l)), labels.join(" | "));
  await menu("Sie ehren"); await page.waitForTimeout(200); const labels2 = await page.$$eval(".cx-menu-title", (e) => e.map((x) => x.textContent)); check("Culture sections do not", !labels2.some((l) => /Add to timeline/.test(l)), labels2.join(" | "));
  await menu("Vor 300"); await page.waitForSelector(".cx-menu-item"); await page.click(".cx-menu-item:has-text('Add to timeline')"); await page.waitForSelector(".cx-hist");
  check("two times are found", (await page.$$(".cx-hist-row")).length === 2, String((await page.$$(".cx-hist-row")).length));
  const modes = await page.$$eval(".cx-hist-row", (rows) => rows.map((r) => r.querySelector(".cx-kind.is-on").dataset.m)); check("the single time is a point, the span a range", modes.join() === "point,range", modes.join());
  const ins = await page.$$eval(".cx-hist-row", (rows) => rows.map((r) => [...r.querySelectorAll('[data-k="at"],[data-k="to"]')].map((i) => i.value).join(" → "))); check("times prefilled", ins[0] === "300 years ago" && ins[1] === "300 years ago → 200 years ago", ins.join(" | "));
  const titles = await page.$$eval(".cx-hist-row [data-k=title]", (e) => e.map((x) => x.value)); check("titles come from the sentence", /Riss/.test(titles[0]) && /Krieg/.test(titles[1]), titles.join(" | "));
  await page.click(".cx-hist button[type=submit]"); await page.waitForTimeout(800);
  const evs = await page.evaluate(() => window.cx.tl.events.filter((e) => e.origin).map((e) => ({ at: e.at, to: e.to, tl: e.timeline, page: e.origin.page, pages: e.pages })));
  check("two history events were created on the history timeline", evs.length === 2 && evs.every((e) => e.tl === "history" && e.page === id && e.pages.includes(id)), JSON.stringify(evs));
  check("one point and one range", evs.some((e) => e.at === -300 && e.to == null) && evs.some((e) => e.at === -300 && e.to === -200), JSON.stringify(evs));
  // timeline view
  await page.evaluate(() => { try { localStorage.removeItem("cx.tl.hist"); } catch {} window.codexApp.openPage("timeline:history"); }); await page.waitForSelector(".cx-tl-lane"); await page.waitForTimeout(400);
  check("hidden by default", (await page.$$(".cx-tl-ev")).length === 0 && (await page.$$(".cx-tl-lane.is-hist")).length === 0, String((await page.$$(".cx-tl-ev")).length));
  const btn = await page.$('[data-a="hist"]'); check("the filter button shows the count", btn && /2/.test(await btn.textContent()), "");
  await btn.click(); await page.waitForTimeout(400);
  const lane = await page.$$eval(".cx-tl-lane.is-hist", (l) => l.map((x) => x.querySelector(".cx-tl-lane-label").textContent.trim() + ":" + x.querySelectorAll(".cx-tl-ev").length));
  check("shown at the bottom in a lane for the page type", lane.length === 1 && /History · Folk:2/.test(lane[0]), lane.join());
  const lanes = await page.$$eval(".cx-tl-lane", (l) => l.map((x) => x.classList.contains("is-hist"))); check("history lanes come after the normal ones", lanes[lanes.length - 1] === true && lanes[0] === false, lanes.join());
  await page.click('[data-mode="list"]'); await page.waitForTimeout(300); check("list mode groups them too", /History · Folk/.test(await page.textContent(".cx-tl-group")) && (await page.$$(".cx-tl-row")).length === 2, "");
  await page.click('[data-a="hist"]'); await page.waitForTimeout(300); check("off again hides them", (await page.$$(".cx-tl-row")).length === 0, "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nhistory timeline ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
