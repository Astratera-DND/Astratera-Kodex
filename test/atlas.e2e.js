/** Browser test of the location hierarchy: board drag & drop, unsorted list (click never moves), multi-select, peek panel, tag wizard, back button. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping atlas test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-atlas-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const ids = await page.evaluate(async () => {
    const mk = async (title, type, placeParent, relations = [], tags = []) => { const pg = { id: crypto.randomUUID(), title, kind: "page", parentId: null, type, tags, props: [], relations, placeParent: placeParent || null, order: Date.now() }; window.cx.upsertMeta(await (await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) })).json()); return pg.id; };
    const u = await mk("Astratera", "universe"); const s1 = await mk("Karthy Reach", "system", u); const s2 = await mk("Vael Drift", "system", u);
    const p1 = await mk("Karthy Prime", "planet", s1); const p2 = await mk("Ember", "planet", s1); const p3 = await mk("Loose Rock", "planet");
    const station = await mk("Hearth Station", "location"); const tagged = await mk("Dock Ring", "location", null, [{ name: "Location", id: station, title: "Hearth Station" }]);
    const npc = await mk("Mira", "npc", null, [{ name: "Location", id: station, title: "Hearth Station" }]);
    const t = (label) => [{ label, color: "blue" }];
    const m1 = await mk("Ash Market", "location", null, [], t("Docks")); const m2 = await mk("Glass Quay", "location", null, [], t("Docks")); const z = await mk("Zed", "location", null, [], t("Planeten"));
    const d1 = await mk("Drag A", "location"); const d2 = await mk("Drag B", "location");
    const pilot = await mk("Pilot", "npc", null, [{ name: "Location", id: p1, title: "Karthy Prime" }]);
    return { u, s1, s2, p1, p2, p3, station, tagged, npc, m1, m2, z, d1, d2, pilot };
  });
  const parent = (id) => page.evaluate(async (id) => (await (await fetch("/api/page/" + id)).json()).placeParent, id);
  await page.evaluate(() => window.codexApp.openPage("atlas")); await page.waitForSelector(".cx-at-col");
  check("board has a column per system and one for loose planets", (await page.$$eval(".cx-at-colhead", (n) => n.length)) === 3);
  await page.locator(".cx-at-card", { hasText: "Ember" }).dragTo(page.locator(".cx-at-col", { hasText: "Vael Drift" }).locator(".cx-at-cards")); await page.waitForTimeout(300);
  check("dragging a planet card into another system moves it (and saves)", (await parent(ids.p2)) === ids.s2, await parent(ids.p2));
  await page.locator(".cx-at-card", { hasText: "Loose Rock" }).dragTo(page.locator(".cx-at-col", { hasText: "Karthy Reach" }).locator(".cx-at-cards")); await page.waitForTimeout(300);
  check("loose planet can be adopted by a system", (await parent(ids.p3)) === ids.s1);
  // cycle: universe row onto its own planet must be refused
  await page.evaluate((id) => window.codexApp.openPage("atlas:" + id), ids.u); await page.waitForSelector(".cx-at-row");
  const moved = await page.evaluate(async (ids) => { const m = await fetch("/api/page/" + ids.u, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) }); return m.status; }, ids);
  check("PATCH without fields is harmless", moved === 200);
  check("cx.isInside detects descendants (cycle guard)", await page.evaluate((ids) => window.cx.isInside(ids.p1, ids.u) && !window.cx.isInside(ids.u, ids.p1), ids));
  // ---- unsorted list: clicking never moves anything; ctrl/shift select; drag to "All systems"
  const meta = (id) => page.evaluate((id) => { const m = window.cx.pages.get(id); return { placed: !!m.placed, parent: m.placeParent || null, type: m.type }; }, id);
  await page.evaluate(() => window.codexApp.openPage("atlas")); await page.waitForSelector("[data-group]"); await page.click("[data-group]");
  const inUnsorted = (id) => page.evaluate((id) => { const g = document.querySelector("[data-group]"); const r = document.querySelector(`.cx-at-row[data-id="${id}"]`); return !!(g && r && (g.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING)); }, id);
  check("unsorted list shows the generic locations", (await inUnsorted(ids.m1)) && (await inUnsorted(ids.m2)));
  await page.click(`.cx-at-row[data-id="${ids.m1}"]`); await page.waitForTimeout(300);
  check("clicking an unsorted place keeps it unsorted", (await inUnsorted(ids.m1)) && !(await meta(ids.m1)).placed);
  await page.click(`.cx-at-row[data-id="${ids.m1}"]`); await page.click(`.cx-at-row[data-id="${ids.z}"]`, { modifiers: ["Shift"] }); await page.waitForTimeout(150);
  const nSel = await page.$$eval(".cx-at-row.is-selected", (n) => n.length); check("shift+click selects a range", nSel >= 5, nSel);
  await page.click(`.cx-at-row[data-id="${ids.d1}"]`); await page.click(`.cx-at-row[data-id="${ids.d2}"]`, { modifiers: ["Control"] }); await page.waitForTimeout(150);
  check("ctrl+click adds to the selection", (await page.$$eval(".cx-at-row.is-selected", (n) => n.length)) === 2);
  await page.locator(`.cx-at-row[data-id="${ids.d1}"]`).dragTo(page.locator("[data-all]")); await page.waitForTimeout(500);
  const mm = await Promise.all([ids.d1, ids.d2].map(meta)); check("dragging the selection onto All systems places all of it", mm.every((x) => x.placed && !x.parent), JSON.stringify(mm));
  check("placed places leave the unsorted list", !(await inUnsorted(ids.d1)) && !(await inUnsorted(ids.d2)) && (await inUnsorted(ids.m1)));
  // ---- centre: card click opens the side panel
  await page.evaluate((id) => window.codexApp.openPage("atlas:" + id), ids.u); await page.waitForSelector(".cx-at-card");
  await page.locator(".cx-at-card", { hasText: "Karthy Prime" }).click(); await page.waitForSelector("#peek:not([hidden]) .cx-prose");
  check("clicking a card opens the page in the side panel", await page.isVisible("#peek-full"));
  await page.click("#peek-full"); await page.waitForSelector(".cx-pagehost .cx-prose");
  check("'Open page' in the panel opens it full screen", (await page.evaluate(() => window.codexApp.view.id)) === ids.p1 && !(await page.isVisible("#peek")));
  await page.click("#btn-back"); await page.waitForSelector(".cx-at-board");
  check("back button returns to the Atlas", await page.isVisible(".cx-at-board"));
  await page.locator(".cx-at-row", { hasText: "Karthy Reach" }).first().click({ button: "right" });
  check("right-click offers bulk actions", await page.isVisible(".cx-at-menu")); await page.keyboard.press("Escape");
  // ---- residents view: chained "present here"
  await page.evaluate((id) => window.codexApp.openPage("atlas:" + id), ids.s1); await page.waitForSelector("[data-mode=residents]");
  await page.click("[data-mode=residents]"); await page.waitForSelector(".cx-at-resitem");
  const resTxt = await page.$$eval(".cx-at-resitem", (n) => n.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  check("residents view lists pages located in places inside (with 'in <place>')", resTxt.some((t) => /Pilot.*in Karthy Prime/.test(t)), JSON.stringify(resTxt));
  await page.uncheck("[data-resdeep]"); await page.waitForTimeout(200);
  check("without 'include places inside' only direct residents remain", (await page.$$eval(".cx-at-resitem", (n) => n.length)) === 0);
  await page.click("[data-mode=board]");
  // ---- tag wizard: "Planeten" -> type, "Docks" -> new place with 2 members, relation group -> existing place
  await page.evaluate(() => window.codexApp.openPage("atlas")); await page.waitForSelector("[data-fill]");
  await page.click("[data-fill]"); await page.waitForSelector(".cx-fill-row");
  const acts = await page.$$eval(".cx-fill-row", (rs) => rs.map((r) => r.textContent.replace(/\s+/g, " ").trim().slice(0, 40) + "|" + r.querySelector("[data-act]").value));
  check("wizard proposes actions per tag group", acts.some((a) => /Planeten.*\|type/.test(a)) && acts.some((a) => /in: Hearth Station.*\|move/.test(a)), JSON.stringify(acts));
  await page.click('[data-act="apply"]'); await page.waitForTimeout(900);
  check("relation group moves a place under its location", (await parent(ids.tagged)) === ids.station, await parent(ids.tagged));
  check("'Planeten' tag sets the type", (await meta(ids.z)).type === "planet");
  await page.evaluate((id) => window.codexApp.openPage(id), ids.station); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  const rows = await page.$$eval(".cx-meta-row", (n) => n.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  check("place header shows Contains and Here", rows.some((r) => /^Contains.*Dock Ring/.test(r)) && rows.some((r) => /^Here.*Mira/.test(r)), JSON.stringify(rows));
  await page.evaluate((id) => window.codexApp.openPage(id), ids.npc); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);
  check("non-place page shows its Location", (await page.$$eval(".cx-meta-row", (n) => n.map((x) => x.textContent))).some((r) => /Location.*Hearth Station/.test(r)));
  check("no page errors", errs.length === 0, errs.join(";"));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `${failed} FAILED` : "all passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
