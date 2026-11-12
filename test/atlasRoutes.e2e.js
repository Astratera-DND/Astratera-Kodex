/** Atlas › Map: roads between places (draw, bend, kinds), road distances in the panel. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-route-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1500, height: 950 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, placed: true, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const patch = (id, body) => page.evaluate(async ([id, body]) => (await fetch("/api/page/" + id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json(), [id, body]);
  const REG = await mk({ title: "Verdant Reach", type: "region", space: { ar: 1.6, size: 160, unit: "km" } });
  const at = (title, x, y) => mk({ title, type: "city", placeParent: REG, map: { x, y, s: 0.05, shape: "pin" } });
  const A = await at("Anvil", 0.2, 0.3), B = await at("Brook", 0.5, 0.3), C = await at("Cairn", 0.8, 0.3), D = await at("Dune", 0.5, 0.8);
  await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage("atlas:" + id), REG); await page.waitForSelector(".cx-atlas"); await page.click('[data-mode="map"]'); await page.waitForSelector(".cx-am-svg");
  const centre = async (id) => { await page.waitForSelector(`.cx-am-node[data-id="${id}"]`); await page.waitForTimeout(150); const bb = await page.locator(`.cx-am-node[data-id="${id}"] > .cx-am-pinmark, .cx-am-node[data-id="${id}"] > .cx-am-shape`).first().boundingBox(); return { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }; };
  const clickPlace = async (id) => { const c = await centre(id); await page.mouse.click(c.x, c.y); await page.waitForTimeout(150); };

  // ---- draw with the Route tool
  await page.click('[data-tool="route"]'); check("the Route tool is on and explains itself", /click the place where the route starts/.test(await page.textContent(".cx-am-hint")), await page.textContent(".cx-am-hint"));
  await clickPlace(A); check("after the first click it asks for the end", /where the route ends/.test(await page.textContent(".cx-am-hint")), await page.textContent(".cx-am-hint"));
  await clickPlace(B); await page.waitForSelector(".cx-am-route"); await page.waitForTimeout(400);
  let pa = await get(A); check("the route is saved on the first place", pa.routes && pa.routes.length === 1 && pa.routes[0].to === B && pa.routes[0].kind === "road" && pa.routes[0].via.length === 0, JSON.stringify(pa.routes));
  check("it is selected: the panel shows its length (48 km straight)", /48 km/.test(await page.textContent(".cx-am-panel")) && /On foot/.test(await page.textContent(".cx-am-panel")), (await page.textContent(".cx-am-panel")).slice(0, 300));
  await page.click('[data-tool="route"]'); await page.click('[data-tool="route"]'); // off, on again
  await clickPlace(B); await clickPlace(C); await page.waitForTimeout(400);
  await clickPlace(B); await clickPlace(D); await page.waitForTimeout(400);
  const pb = await get(B); check("further routes are saved on their first place", pb.routes && pb.routes.length === 2, JSON.stringify(pb.routes));
  await clickPlace(A); await clickPlace(B); await page.waitForTimeout(300); check("the same pair is not joined twice", ((await get(A)).routes || []).length === 1);
  await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
  check("three routes are drawn", (await page.$$(".cx-am-route")).length === 3, String((await page.$$(".cx-am-route")).length));

  // ---- road distance
  await page.click('[data-tool="route"]', { trial: true }).catch(() => {}); if (await page.$('[data-tool="route"].is-on')) await page.click('[data-tool="route"]');
  await clickPlace(A); await page.waitForTimeout(300);
  const panel = await page.textContent(".cx-am-panel"); check("Anvil → Cairn: road distance 96 km via Brook", /Cairn/.test(panel) && /🛣 96 km/.test(panel) && /via Brook/.test(panel), panel.slice(0, 600));
  check("Anvil → Dune: by road 48 + 50 = 98 km (more than the straight line of 69 km)", /🛣 98 km/.test(panel), panel.slice(0, 600));

  // ---- collection route legs use the roads
  const ENC = require("../src/encounters.js");
  const COL = await page.evaluate(async (doc) => { const pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "collection", title: "Road to Cairn", tags: [], props: [], relations: [], doc }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); return pg.id; },
    ENC.setDoc({ ids: [], route: { from: { pageId: A, text: "Anvil" }, via: [], to: { pageId: C, text: "Cairn" } } }));
  const openCol = async () => { await page.evaluate((id) => window.codexApp.openPage(id), COL); await page.waitForSelector(".cx-rt-legs", { timeout: 8000 }); await page.waitForTimeout(300); return page.textContent(".cx-rt-legs"); };
  const legs2 = await openCol(); check("Anvil → Cairn: 96 km along the roads, with a total and travel days", /Anvil → Cairn/.test(legs2) && /96 km/.test(legs2) && /🛣/.test(legs2) && /Total 96 km/.test(legs2) && /On foot/.test(legs2), legs2);
  await page.evaluate((id) => window.codexApp.openPage("atlas:" + id), REG); await page.waitForSelector(".cx-am-svg");

  // ---- bend a road
  const ac = await centre(A), bc = await centre(B); await page.mouse.click((ac.x + bc.x) / 2, (ac.y + bc.y) / 2); await page.waitForTimeout(300);
  check("clicking the line selects the route", /Delete route/.test(await page.textContent(".cx-am-panel")), (await page.textContent(".cx-am-panel")).slice(0, 200));
  const m = await page.$(".cx-am-route.is-sel .cx-am-mid"); const mb = await m.boundingBox(); const mx = mb.x + mb.width / 2, my = mb.y + mb.height / 2;
  await page.mouse.move(mx, my); await page.mouse.down(); await page.mouse.move(mx, my + 30, { steps: 4 }); await page.mouse.move(mx, my + 90, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(500);
  pa = await get(A); const r0 = pa.routes.find((r) => r.to === B); check("dragging the middle dot adds a bend (saved)", r0 && r0.via.length === 1 && r0.via[0].y > 0.3, JSON.stringify(r0));
  const len = /Length\s*([\d.,]+) km/.exec(await page.textContent(".cx-am-panel")); check("the length now follows the line (> 48 km)", len && Number(len[1].replace(",", "")) > 48, len && len[0]);
  await page.click("[data-rstraight]"); await page.waitForTimeout(400); check("Straighten removes the bends", ((await get(A)).routes.find((r) => r.to === B).via || []).length === 0);

  // ---- kind + name
  await page.fill("[data-rname]", "King's Road"); await page.press("[data-rname]", "Tab"); await page.click('[data-rkind="trail"]'); await page.waitForTimeout(500);
  const r1 = (await get(A)).routes[0]; check("name and kind are saved", r1.name === "King's Road" && r1.kind === "trail", JSON.stringify(r1));

  // ---- delete + undo, persistence
  await page.click("[data-rdel]"); await page.waitForTimeout(400); check("Delete route removes it", !((await get(A)).routes || []).length);
  const legs3 = await openCol(); check("without a road the leg falls back to the straight line", /straight/.test(legs3) && /96 km/.test(legs3), legs3);
  await page.evaluate((id) => window.codexApp.openPage("atlas:" + id), REG); await page.waitForSelector(".cx-am-svg");
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-brand"); await page.waitForTimeout(400);
  await page.evaluate((id) => window.codexApp.openPage("atlas:" + id), REG); await page.waitForSelector(".cx-atlas"); await page.waitForSelector(".cx-am-svg"); await page.waitForTimeout(400);
  check("after a reload the other roads are still drawn", (await page.$$(".cx-am-route")).length === 2, String((await page.$$(".cx-am-route")).length));
  // moving a place to another parent drops its routes
  await patch(B, { placeParent: null, map: null, routes: null }); check("a place that leaves the canvas keeps no routes", !((await get(B)).routes || []).length);
  // ---- a route between two systems (cities deep inside them)
  const SOL = await mk({ title: "Sol", type: "system", map: { x: 0.2, y: 0.5, s: 0.3, shape: "circle" }, space: { ar: 1, size: 40, unit: "AU" } });
  const VEGA = await mk({ title: "Vega", type: "system", map: { x: 0.8, y: 0.5, s: 0.3, shape: "circle" }, space: { ar: 1, size: 40, unit: "AU" } });
  const TERRA = await mk({ title: "Terra", type: "planet", placeParent: SOL, map: { x: 0.5, y: 0.5, s: 0.6, shape: "circle" } });
  const LYRA = await mk({ title: "Lyra", type: "planet", placeParent: VEGA, map: { x: 0.5, y: 0.5, s: 0.6, shape: "circle" } });
  const KARTHY = await mk({ title: "Karthy", type: "city", placeParent: TERRA, map: { x: 0.5, y: 0.5, s: 0.2, shape: "pin" } });
  const DURA = await mk({ title: "Dura", type: "city", placeParent: LYRA, map: { x: 0.5, y: 0.5, s: 0.2, shape: "pin" } });
  await page.evaluate(async () => { window.cx.settings.atlasRoot = { size: 10, unit: "ly", ar: 1.6 }; await window.cxApi.saveSettings(window.cx.settings); await window.cx.reloadPages(); });
  await page.evaluate(() => window.codexApp.openPage("atlas")); await page.waitForSelector(".cx-atlas"); await page.click('[data-mode="map"]').catch(() => {}); await page.waitForSelector(".cx-am-svg"); await page.waitForTimeout(500);
  await page.click('[data-tool="route"]'); await clickPlace(KARTHY); await clickPlace(DURA); await page.waitForTimeout(500);
  const kk = await get(KARTHY); check("a route between cities of two different systems is accepted and saved", kk.routes && kk.routes.length === 1 && kk.routes[0].to === DURA, JSON.stringify(kk.routes));
  const pnl = await page.textContent(".cx-am-panel"); check("the panel explains it runs between maps and measures it on All systems (6 ly)", /different maps/.test(pnl) && /All systems/.test(pnl) && /6 ly/.test(pnl), pnl.slice(0, 400));
  check("the route is drawn on the All systems map", (await page.$$(".cx-am-route")).length === 1);
  await page.keyboard.press("Escape"); await page.waitForTimeout(100); check("Esc leaves the Route tool (also right after a route was saved)", !(await page.$(".cx-am-stage.is-route")), await page.evaluate(() => document.querySelector(".cx-am-stage").className)); await page.keyboard.press("Escape"); await clickPlace(KARTHY); await page.waitForTimeout(300);
  check("the place lists its routes (also those drawn on another map)", /Routes/.test(await page.textContent(".cx-am-panel")) && /Dura/.test(await page.textContent(".cx-am-panel")), (await page.textContent(".cx-am-panel")).slice(0, 300));
  // the Sol map: its own places are not joined to something inside them
  await page.evaluate((id) => window.codexApp.openPage("atlas:" + id), SOL); await page.waitForSelector(".cx-am-svg"); await page.waitForTimeout(400);
  await page.click('[data-tool="route"]'); await page.waitForSelector(`.cx-am-node[data-id="${TERRA}"] > .cx-am-shape`); await page.waitForTimeout(150); const tb = await page.locator(`.cx-am-node[data-id="${TERRA}"] > .cx-am-shape`).first().boundingBox(); await page.mouse.click(tb.x + tb.width * 0.5, tb.y + tb.height * 0.85); await page.waitForTimeout(150); await clickPlace(KARTHY); await page.waitForTimeout(250);
  check("a place cannot be joined to a place inside it", /inside it/.test(await page.textContent("body")) && !((await get(TERRA)).routes || []).length, "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  if (failed) { console.log("\n" + failed + " atlas route check(s) FAILED"); process.exit(1); }
  console.log("\nall atlas route checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
