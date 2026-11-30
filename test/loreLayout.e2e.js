/** v0.44: Lore page – groups folded at first, Fold all remembered, compact rows, marked passages in a Culture section shown as links instead of twice. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-llay-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t, xlink) => ({ type: "paragraph", ...(xlink ? { attrs: { xlink } } : {}), content: [{ type: "text", text: t }] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const post = (u, body) => page.evaluate(async ([u, body]) => (await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json(), [u, body]);
  const WIND = "Die Toten werden dem Wind übergeben.";
  const folk = await mk({ title: "Die Aurelier", type: "folk" }); const other = await mk({ title: "Helion", type: "planet", doc: { type: "doc", content: [{ type: "toggle", attrs: { open: true, role: "culture", level: 0 }, content: [P("Culture"), P("Auf Helion wird nie geschlafen.")] }] } });
  const entry = await post("/api/lore", { title: "Wind burial", text: WIND, page: folk, quote: WIND });
  await page.evaluate(async ([folk, id, WIND]) => { const P = (t, xlink) => ({ type: "paragraph", ...(xlink ? { attrs: { xlink } } : {}), content: [{ type: "text", text: t }] }); const pg = await (await fetch("/api/page/" + folk)).json(); pg.doc = { type: "doc", content: [{ type: "toggle", attrs: { open: true, role: "culture", level: 0 }, content: [P("Culture"), P("Sie lieben Musik."), P(WIND, "lore:" + id), P("Sie trauern drei Tage.")] }] }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); }, [folk, entry.id, WIND]);
  const openLore = async () => { await page.evaluate(async () => { await window.cx.reloadPages(); window.codexApp.openPage("home"); }); await page.waitForTimeout(200); await page.evaluate(() => window.codexApp.openPage("lore")); await page.waitForSelector(".cx-lore-page"); await page.waitForTimeout(500); };
  await openLore();
  check("page groups start folded; their header lists the titles", (await page.$$(".cx-lore-card")).length === 0 && /Wind burial/.test(await page.textContent(".cx-lore-page.is-folded .cx-lore-pv")), await page.textContent(".cx-lore-page"));
  check("the button offers “Unfold all”", (await page.textContent("[data-foldall]")) === "Unfold all", "");
  await page.click("[data-foldall]"); await page.waitForSelector(".cx-lore-card"); await page.waitForTimeout(500);
  check("Unfold all opens every group", (await page.$$(".cx-lore-page.is-folded")).length === 0 && (await page.textContent("[data-foldall]")) === "Fold all", "");
  const sec = '.cx-lore-card.is-section[data-id^="sec:' + folk + '"]';
  const secText = await page.textContent(sec + " .cx-lore-ed"); const entryText = await page.textContent('.cx-lore-card:not(.is-section) .cx-lore-ed');
  check("the Culture section shows its own text, not the marked passage again", /Sie lieben Musik/.test(secText) && /drei Tage/.test(secText) && !secText.includes("Wind übergeben"), secText);
  check("…but a link to the marked entry in its place", /Wind burial/.test(await page.textContent(sec + " .cx-cref")), "");
  check("the marked entry shows the passage", entryText.includes("Wind übergeben"), entryText);
  await page.click('[data-kind="section"]'); await page.waitForTimeout(500);
  check("“Whole sections” shows the section complete", (await page.textContent(sec + " .cx-lore-ed")).includes("Wind übergeben"), "");
  await page.click('[data-kind="all"]'); await page.waitForTimeout(300);
  // compact
  await page.click('[data-view="compact"]'); await page.waitForTimeout(500);
  check("compact: one row per lore, no cards, no editors until a row is opened", (await page.$$(".cx-lore-row")).length === 3 && (await page.$$(".cx-lore-card")).length === 0 && (await page.$$(".cx-lore-row .cx-lore-ed")).length === 0, String((await page.$$(".cx-lore-row")).length));
  check("a row shows title and first line", /Wind burial/.test(await page.textContent(".cx-lore-row")), "");
  await page.click(".cx-lore-row .cx-lore-rh"); await page.waitForSelector(".cx-lore-row.is-open .cx-lore-ed .ProseMirror", { timeout: 4000 });
  check("clicking a row opens its text", /./.test(await page.textContent(".cx-lore-row.is-open .cx-lore-ed")), "");
  // memory
  await page.click("[data-foldall]"); await page.waitForTimeout(300);
  check("Fold all folds every group", (await page.$$(".cx-lore-page:not(.is-folded)")).length === 0 && (await page.textContent("[data-foldall]")) === "Unfold all", "");
  await openLore();
  check("the fold state and the compact mode are remembered", (await page.$$(".cx-lore-page:not(.is-folded)")).length === 0 && (await page.$$eval("[data-view].is-on", (n) => n.map((x) => x.dataset.view)))[0] === "compact", "");
  await page.click(".cx-lore-page .cx-lore-ph"); await page.waitForTimeout(300); await openLore();
  check("a single group stays open after you opened it", (await page.$$(".cx-lore-page:not(.is-folded)")).length === 1, String((await page.$$(".cx-lore-page:not(.is-folded)")).length));
  await page.fill(".cx-lore-q", "schlafen"); await page.waitForTimeout(400);
  check("a search opens the groups with hits", (await page.$$(".cx-lore-row")).length === 1, "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); console.log(failed ? failed + " failed" : "lore layout ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
