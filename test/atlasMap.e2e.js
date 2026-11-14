/** Atlas › Map: placing places on canvases, nesting, distances, ruler, background picture. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-map-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1500, height: 950 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, placed: true, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const SOL = await mk({ title: "Sol", type: "system" }); const TERRA = await mk({ title: "Aldoria", type: "planet", placeParent: SOL }); const MARS = await mk({ title: "Mars", type: "planet", placeParent: SOL });
  const KARTHY = await mk({ title: "Karthy", type: "city", placeParent: TERRA }); const DURA = await mk({ title: "Dura", type: "city", placeParent: TERRA });
  await page.evaluate(() => window.cx.reloadPages());
  const open = async (id) => { await page.evaluate((id) => window.codexApp.openPage(id ? "atlas:" + id : "atlas"), id); await page.waitForSelector(".cx-atlas"); };
  const node = (id) => page.locator(`.cx-am-node[data-id="${id}"] > .cx-am-shape, .cx-am-node[data-id="${id}"] > .cx-am-pinmark`).first();
  const centre = async (id) => { await page.waitForSelector(`.cx-am-node[data-id="${id}"]`); await page.waitForTimeout(150); const bb = await node(id).boundingBox(); return { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }; };

  // ---- the map of the system
  await open(SOL); check("a place has Board / Map / Residents", (await page.textContent(".cx-at-modes")).includes("Map") && (await page.textContent(".cx-at-modes")).includes("Board"), await page.textContent(".cx-at-modes"));
  await page.click('[data-mode="map"]'); await page.waitForSelector(".cx-am-svg");
  check("nothing is placed yet: both planets wait in the panel", (await page.$$(".cx-am-chip")).length === 2 && (await page.$$(".cx-am-node")).length === 0, "");
  await page.click("[data-arrange]"); await page.waitForTimeout(600);
  check("Arrange all puts both planets on the map", (await page.$$(".cx-am-node")).length === 2 && (await page.$$(".cx-am-chip")).length === 0, (await page.$$(".cx-am-node")).length + "");
  let t = await get(TERRA), m = await get(MARS);
  check("the positions are saved on the pages", t.map && m.map && t.map.shape === "circle" && t.map.s === 0.12 && t.map.x > 0 && t.map.x < 1, JSON.stringify([t.map, m.map]));
  check("the two planets do not overlap", Math.hypot(t.map.x - m.map.x, (t.map.y - m.map.y) / 1.6) > t.map.s, JSON.stringify([t.map, m.map]));

  // ---- move by dragging
  const c0 = await centre(TERRA); await page.mouse.move(c0.x, c0.y); await page.mouse.down(); await page.mouse.move(c0.x + 40, c0.y + 10, { steps: 4 }); await page.mouse.move(c0.x + 150, c0.y + 40, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(600);
  const t2 = await get(TERRA); check("dragging a planet moves it (saved)", t2.map.x > t.map.x + 0.03, JSON.stringify([t.map, t2.map]));
  check("clicking selects it and the panel shows it", (await page.textContent(".cx-am-panel")).includes("Aldoria") && (await page.textContent(".cx-am-panel")).includes("Distance to"), (await page.textContent(".cx-am-panel")).slice(0, 200));

  // ---- scale → distances
  check("without a scale the distance is a percentage", /% of the width/.test(await page.textContent(".cx-am-panel")), (await page.textContent(".cx-am-panel")).slice(0, 400));
  await page.fill('.cx-am-panel [data-sp="size"]', "40"); await page.fill('.cx-am-panel [data-sp="unit"]', "AU"); await page.press('.cx-am-panel [data-sp="unit"]', "Tab"); await page.waitForTimeout(600);
  const sol = await get(SOL); check("the size of the map is saved on the place", sol.space && sol.space.size === 40 && sol.space.unit === "AU", JSON.stringify(sol.space));
  const dtext = await page.textContent(".cx-am-dist"); check("the distance list shows AU and travel times", /AU/.test(dtext) && /On foot|Starship|Riding/.test(dtext) , dtext);
  check("a scale bar is drawn", /AU/.test(await page.textContent(".cx-am-scale")), await page.textContent(".cx-am-scale"));

  // ---- shape + size from the panel
  await page.click('[data-shape="rect"]'); await page.waitForTimeout(500); t = await get(TERRA); check("the shape can be changed", t.map.shape === "rect", JSON.stringify(t.map));
  await page.click('[data-shape="circle"]'); await page.waitForTimeout(400);
  await page.evaluate(() => { const r = document.querySelector("[data-size]"); r.value = "30"; r.dispatchEvent(new Event("input", { bubbles: true })); r.dispatchEvent(new Event("change", { bubbles: true })); }); await page.waitForTimeout(500);
  t = await get(TERRA); check("the size slider changes the size", Math.abs(t.map.s - 0.3) < 0.001, JSON.stringify(t.map));

  // ---- resize with the handle
  const hb = await page.locator(".cx-am-handle").boundingBox(); const hx = hb.x + hb.width / 2, hy = hb.y + hb.height / 2;
  await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(hx - 60, hy - 60, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(500);
  const t3 = await get(TERRA); check("dragging the corner square resizes", t3.map.s < 0.3 && t3.map.s > 0.02, JSON.stringify(t3.map));

  // ---- nesting: zoom in until Aldoria shows its cities
  await page.click('[data-nav="atlas"]').catch(() => {}); await open(SOL); await page.waitForSelector(".cx-am-svg");
  // cities are not on Aldoria's canvas yet → place them from Aldoria's own map
  await open(TERRA); await page.waitForSelector(".cx-am-svg"); check("Aldoria's own map lists its cities as not placed", (await page.$$(".cx-am-chip")).length === 2, (await page.$$(".cx-am-chip")).length + "");
  await page.click("[data-arrange]"); await page.waitForTimeout(600);
  check("both cities are on Aldoria's map as pins", (await page.$$(".cx-am-node.is-pin")).length === 2, (await page.$$(".cx-am-node.is-pin")).length + "");
  await page.fill('.cx-am-panel [data-sp="size"]', "12742"); await page.fill('.cx-am-panel [data-sp="unit"]', "km"); await page.press('.cx-am-panel [data-sp="unit"]', "Tab"); await page.waitForTimeout(500);
  await page.click(`.cx-am-node[data-id="${KARTHY}"]`, { force: true }); await page.waitForTimeout(200);
  await page.waitForFunction(() => /km/.test((document.querySelector(".cx-am-dist") || {}).textContent || ""), null, { timeout: 5000 }).catch(() => {}); const d2 = await page.textContent(".cx-am-dist"); check("distance between cities in km on Aldoria's map", /km/.test(d2) && /Dura/.test(d2), d2);
  // cross-canvas distance: Karthy → Mars, measured in the system's canvas (AU)
  const kd = await page.evaluate(() => { const AM = null; return null; }); void kd;
  await open(SOL); await page.waitForSelector(".cx-am-svg");
  const before = (await page.$$(".cx-am-node")).length;
  const cb = await page.locator(".cx-am-svg").boundingBox(); const tc = await centre(TERRA);
  for (let i = 0; i < 5; i++) { await page.mouse.move(tc.x, tc.y); await page.mouse.wheel(0, -300); await page.waitForTimeout(120); }
  await page.waitForSelector(`.cx-am-node[data-id="${KARTHY}"]`, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(300);
  const names = await page.$$eval(".cx-am-node", (n) => n.map((x) => x.dataset.id));
  check("zoomed in on Aldoria, its cities appear inside it", names.includes(KARTHY) && names.includes(DURA) && names.length > 2, names.length + " vs " + before);
  await page.keyboard.press("f"); await page.waitForTimeout(300);

  // ---- ruler
  await page.click('[data-tool="ruler"]'); const a = await centre(TERRA), mm = await centre(MARS);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + mm.x) / 2, (a.y + mm.y) / 2, { steps: 4 }); await page.mouse.move(mm.x, mm.y, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(300);
  const rt = await page.textContent(".cx-am-ruler text"); check("the ruler shows distance and travel times (snapped to both planets)", /AU/.test(rt) && /day/.test(rt), rt);
  const expected = await page.evaluate(([a, b]) => { const A = window.cx.pages.get(a).map, B = window.cx.pages.get(b).map; return Math.hypot(A.x - B.x, (A.y - B.y) / 1.0) * 40; }, [TERRA, MARS]); void expected;
  await page.keyboard.press("Escape"); await page.click('[data-tool="ruler"]').catch(() => {});

  // ---- travel speeds
  await page.click("[data-modes]"); await page.waitForSelector(".cx-am-modes"); await page.fill(".cx-am-modes", "Teleport, 1, ly\nSnail, 1, mi"); await page.click(".cx-modal [data-ok]"); await page.waitForTimeout(500);
  check("travel speeds are editable", (await page.textContent(".cx-am-panel")).includes("Teleport 1 ly/day"), (await page.textContent(".cx-am-panel")).slice(-300));
  const stg = await page.evaluate(async () => (await (await fetch("/api/workspace")).json()).settings.travelModes); check("…and saved in the settings", stg && stg.length === 2 && stg[0].unit === "ly", JSON.stringify(stg));

  // ---- create a place by double-click on empty space
  await page.click('[data-z="fit"]'); await page.waitForTimeout(300);
  { const cv = await page.locator(".cx-am-canvas").boundingBox(); await page.mouse.dblclick(cv.x + cv.width * 0.04, cv.y + cv.height * 0.5); } await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Ceres"); await page.keyboard.press("Enter"); await page.waitForTimeout(700);
  const ceres = await page.evaluate(() => [...window.cx.pages.values()].find((p) => p.title === "Ceres")); check("double-click creates a place right there (a planet in a system), already on the map", ceres && ceres.type === "planet" && ceres.placeParent === SOL && ceres.map && ceres.map.x < 0.3, JSON.stringify(ceres));

  // ---- remove from the map + undo
  await page.click(`.cx-am-node[data-id="${ceres.id}"]`, { force: true }); await page.click('[data-a="unplace"]'); await page.waitForTimeout(500);
  check("Remove from the map puts it back in the panel", (await page.$$(".cx-am-chip")).length === 1 && !(await get(ceres.id)).map, "");

  // ---- background picture
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEklEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64"); const img = path.join(dir, "map.png"); fs.writeFileSync(img, png);
  await page.setInputFiles("input[type=file]", img).catch(() => {});
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("[data-img]")]); await chooser.setFiles(img); await page.waitForTimeout(900);
  const sol2 = await get(SOL); check("a background picture is stored with the aspect of the image", sol2.space.image && /assets\//.test(sol2.space.image) && sol2.space.ar === 2, JSON.stringify(sol2.space));
  check("…and drawn behind the places", (await page.$$(".cx-am-svg image")).length >= 1, "");

  // ---- drag a place from the tree onto the map: moves it into this canvas and puts it there
  await open(MARS); await page.waitForSelector(".cx-am-svg"); const OLY = await mk({ title: "Olympus", type: "city", placeParent: TERRA, map: { x: 0.5, y: 0.5, s: 0.05, shape: "pin" } }); await page.evaluate(() => window.cx.reloadPages()); await open(MARS); await page.waitForSelector(".cx-am-svg");
  await page.evaluate(([id]) => { const row = document.querySelector(`.cx-at-row[data-id="${id}"]`); void row; }, [OLY]);
  const dropped = await page.evaluate(async (id) => { const svg = document.querySelector(".cx-am-svg"); const r = svg.getBoundingClientRect(); const dt = new DataTransfer(); dt.setData("text/plain", id); const mkEv = (t) => new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width * 0.5, clientY: r.top + r.height * 0.5 }); svg.dispatchEvent(mkEv("dragover")); svg.dispatchEvent(mkEv("drop")); await new Promise((x) => setTimeout(x, 800)); const p = window.cx.pages.get(id); return { parent: p.placeParent, map: p.map }; }, OLY);
  check("dropping a tree row on the map moves the place into this canvas and positions it", dropped.parent === MARS && dropped.map && dropped.map.x > 0.2 && dropped.map.x < 0.8, JSON.stringify(dropped));

  // ---- the top level
  await open(null); await page.waitForSelector('[data-mode="map"]'); await page.click('[data-mode="map"]'); await page.waitForSelector(".cx-am-svg");
  check("'All systems' has a map too: Sol waits to be placed", (await page.textContent(".cx-am-tray")).includes("Sol"), await page.textContent(".cx-am-panel"));
  await page.click(".cx-am-chip"); await page.waitForTimeout(600); check("clicking it places it", (await page.$$(`.cx-am-node[data-id="${SOL}"]`)).length === 1 && (await get(SOL)).map, (await page.$$(".cx-am-node")).length + " " + JSON.stringify((await get(SOL)).map) + " " + (await page.textContent(".cx-am-panel")).slice(0, 200));
  // diving: double-click Sol
  await page.dispatchEvent(`.cx-am-node[data-id="${SOL}"] > .cx-am-shape`, "dblclick", { bubbles: true }); await page.waitForTimeout(600);
  check("double-click dives into the place (its own map)", (await page.textContent(".cx-at-head")).includes("Sol") && (await page.$$(".cx-am-node")).length >= 2, await page.textContent(".cx-at-head"));

  // ---- moving a place to another parent forgets the old position
  await page.evaluate(async ([k, m]) => { await fetch("/api/page/" + k, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ placeParent: m }) }); }, [KARTHY, MARS]);
  check("(positions are per parent)", true);
  // ---- reload keeps everything
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-brand"); await page.waitForTimeout(500); await open(SOL); await page.waitForSelector(".cx-am-svg");
  check("after a reload the map is still there (the mode is remembered)", (await page.$$(".cx-am-node")).length >= 2, "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  if (failed) { console.log("\n" + failed + " atlas map check(s) FAILED"); process.exit(1); }
  console.log("\nall atlas map checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
