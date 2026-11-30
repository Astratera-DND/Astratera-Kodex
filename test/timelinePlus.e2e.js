/** Days view: the playhead snaps to days, milestones can be dragged / stretched horizontally in edit mode; Ctrl+click creates an event in the lane / row under the mouse; player tracks. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-plus-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 800 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const S = await page.evaluate(async () => {
    const tl = window.cx.tl.timelines.find((t) => t.kind === "campaign"); for (const e of window.cx.tl.events.filter((x) => x.timeline === tl.id)) await window.cxApi.eventDelete(e.id);
    const t1 = tl.tracks[0].id; await window.cxApi.timelineSave(tl.id, { tracks: [{ ...tl.tracks[0], subs: [{ id: "s1", name: "Row B", shade: 0.2, color: null }] }, { id: "pl", name: "Players", color: "green", type: "player" }, { id: "t3", name: "Scouts", color: "orange" }], current: null }); await window.cx.refreshTimelines();
    const mk = (title, at, x = {}) => window.cx.saveEvent({ timeline: tl.id, track: t1, title, at, pages: [], kinds: ["normal"], ...x });
    const a = await mk("Alpha", 1, { day: 0, len: 10 }), b = await mk("Beta", 2, { day: 20, len: 10 }); return { tl: tl.id, t1, a: a.id, b: b.id };
  });
  await page.evaluate((id) => window.codexApp.openPage("timeline:" + id), S.tl); await page.waitForSelector(".cx-tl-ev"); await page.waitForTimeout(500);
  check("Days view is on", (await page.$(".cx-tl-canvas.is-scaled")) !== null, "");
  // ---- the playhead snaps to days
  const drag = async (sel, dx, dy = 0) => { const bx = await (await page.$(sel)).boundingBox(); const x = bx.x + bx.width / 2, y = bx.y + bx.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(500); };
  const geo = async () => page.evaluate(() => { const g = (t) => { const n = [...document.querySelectorAll(".cx-tl-ev")].find((x) => x.textContent.includes(t)); return n ? { l: parseFloat(n.style.left), w: parseFloat(n.style.width) } : null; }; const ticks = [...document.querySelectorAll(".cx-tl-tick")].map((t) => ({ x: parseFloat(t.style.left), t: t.textContent.trim() })); return { a: g("Alpha"), b: g("Beta"), ticks }; });
  let g = await geo(); const scale = async () => { const q = await geo(); const a = q.ticks.find((t) => t.t === "Day 0"), c = q.ticks.find((t) => t.t === "Day 10"); const left = await page.$eval(".cx-tl-axis-line", (e) => e.getBoundingClientRect().left); return a && c ? { ppu: (c.x - a.x) / 10, x: (d) => left + a.x + d * ((c.x - a.x) / 10) } : null; };
  let sc = await scale(); check("axis has day ticks", !!sc, JSON.stringify(g.ticks));
  const dragTo = async (sel, x) => { const bx = await (await page.$(sel)).boundingBox(); const y = bx.y + bx.height / 2; await page.mouse.move(bx.x + bx.width / 2, y); await page.mouse.down(); await page.mouse.move((bx.x + bx.width / 2 + x) / 2, y, { steps: 4 }); await page.mouse.move(x, y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(500); };
  await dragTo("[data-play]", sc.x(14.4)); // ≈ day 14
  const tlA = await page.evaluate((id) => window.cx.timeline(id), S.tl);
  check("the playhead was dropped on whole day 14 (not on a milestone)", tlA.currentDay === 14 && tlA.current === S.a, JSON.stringify({ d: tlA.currentDay, c: tlA.current }));
  const ph = await page.$eval("[data-play]", (p) => p.textContent.trim()); const hd = await page.$eval(".cx-tlv-sub", (e) => e.textContent);
  check("handle and header say day 14", /Day 14/.test(ph) && /14 days since the beginning/.test(hd), ph + " | " + hd);
  sc = await scale(); await dragTo("[data-play]", sc.x(24.3)); // into Beta (day 24)
  const tlB = await page.evaluate((id) => window.cx.timeline(id), S.tl); check("later: day 24 in Beta", tlB.currentDay === 24 && tlB.current === S.b, JSON.stringify(tlB.currentDay));
  await page.evaluate(async (S) => { await window.cxApi.timelineSave(S.tl, { current: S.a }); await window.cx.refreshTimelines(); }, S);
  check("setting the milestone alone resets the day", (await page.evaluate((id) => window.cx.timeline(id).currentDay, S.tl)) === null, "");
  // ---- horizontal drag in edit mode (Days view)
  await page.click('[data-a="edit"], .cx-btn:has-text("Edit")'); await page.waitForTimeout(300);
  sc = await scale(); await drag('.cx-tl-ev:has-text("Beta")', Math.round(sc.ppu * 5.2));
  let be = await page.evaluate((id) => window.cx.tl.events.find((e) => e.id === id), S.b); check("dragging a card moves it by whole days and keeps its length", be.day === 25 && be.len === 10 && be.dayEnd === 35, JSON.stringify(be));
  sc = await scale(); await drag('.cx-tl-ev:has-text("Beta") .cx-h-r', Math.round(sc.ppu * 5));
  be = await page.evaluate((id) => window.cx.tl.events.find((e) => e.id === id), S.b); check("the right edge stretches it", be.day === 25 && be.len === 15, JSON.stringify(be));
  sc = await scale(); await drag('.cx-tl-ev:has-text("Beta") .cx-h-l', Math.round(sc.ppu * 5));
  be = await page.evaluate((id) => window.cx.tl.events.find((e) => e.id === id), S.b); check("the left edge moves the start, the end stays", be.day === 30 && be.dayEnd === 40, JSON.stringify(be));
  // ---- Ctrl + click: a plus cursor, a new event in that track / row
  await page.click('.cx-btn:has-text("Edit")'); await page.waitForTimeout(300); // leave edit mode
  await page.keyboard.down("Control"); await page.waitForTimeout(100);
  const cur = await page.$eval(".cx-tl-lane > .cx-tl-lane-body", (e) => getComputedStyle(e).cursor); check("holding Ctrl turns the cursor into a plus", /svg/.test(cur), cur);
  const lane = await page.$('.cx-tl-lane[data-track="t3"] > .cx-tl-lane-body'); const lb = await lane.boundingBox();
  const g2 = await geo(); const x0 = (await page.$eval('.cx-tl-canvas', (c) => c.getBoundingClientRect().left)); const tk = g2.ticks.find((t) => t.t === "Day 20"); const clickX = lb.x + (tk.x - 0) + 0.0; // lane body starts at the canvas label width
  await page.mouse.click(clickX, lb.y + lb.height / 2); await page.waitForSelector(".cx-ev");
  const ctx = await page.evaluate(() => ({ track: document.querySelector('.cx-ev select[name="track"]').value, day: document.querySelector('.cx-ev input[name="dstart"]').value, title: document.querySelector(".cx-modal-title").textContent }));
  check("Ctrl+click opens a new event in the clicked track at the clicked day", ctx.track === "t3" && /^New/.test(ctx.title) && ctx.day === "20", JSON.stringify(ctx));
  await page.keyboard.up("Control");
  await page.fill('.cx-ev input[name="title"]', "Scout report"); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(500);
  const sr = await page.evaluate(() => window.cx.tl.events.find((e) => e.title === "Scout report")); check("saved in that track with the day", sr && sr.track === "t3" && sr.day === 20 && !sr.kinds.includes("player"), JSON.stringify(sr));
  // subtrack row
  await page.keyboard.down("Control"); const band = await (await page.$('.cx-tl-lane[data-track="' + S.t1 + '"] .cx-tl-band[data-sub="s1"]')).boundingBox();
  await page.mouse.click(band.x + 500, band.y + band.height / 2); await page.waitForSelector(".cx-ev"); await page.keyboard.up("Control");
  const sctx = await page.evaluate(() => ({ track: document.querySelector('.cx-ev select[name="track"]').value, sub: document.querySelector('.cx-ev select[name="sub"]').value })); check("Ctrl+click in a subtrack row preselects the row", sctx.track === S.t1 && sctx.sub === "s1", JSON.stringify(sctx));
  await page.click('.cx-ev button[data-act="cancel"]'); await page.waitForTimeout(200);
  // ---- player track
  await page.click('[data-a="new"], .cx-btn:has-text("Event")'); await page.waitForSelector(".cx-ev");
  await page.selectOption('.cx-ev select[name="track"]', "pl"); const kinds = await page.$$eval(".cx-ev .cx-kind[data-k].is-on", (b) => b.map((x) => x.dataset.k)); check("a new event in a player track is player related by default", kinds.join() === "player", kinds.join());
  await page.selectOption('.cx-ev select[name="track"]', "t3"); const k2 = await page.$$eval(".cx-ev .cx-kind[data-k].is-on", (b) => b.map((x) => x.dataset.k)); check("switching back to another track resets it", k2.join() === "normal", k2.join());
  await page.selectOption('.cx-ev select[name="track"]', "pl"); await page.click('.cx-ev .cx-kind[data-k="rumor"]'); await page.selectOption('.cx-ev select[name="track"]', "t3"); const k3 = await page.$$eval(".cx-ev .cx-kind[data-k].is-on", (b) => b.map((x) => x.dataset.k)); check("a kind chosen by hand is left alone", k3.includes("rumor"), k3.join());
  await page.click('.cx-ev button[data-act="cancel"]'); await page.waitForTimeout(200);
  const viaApi = await page.evaluate(async (S) => (await window.cx.saveEvent({ timeline: S.tl, track: "pl", title: "From the players", at: 3, pages: [] })).kinds, S); check("the store also defaults player tracks (API)", viaApi.join() === "player", viaApi.join());
  check("the lane label shows the player tag", (await page.$$('.cx-tl-lane[data-track="pl"] .cx-tl-ptag')).length === 1, "");
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? "\n" + failed + " failed" : "all passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
