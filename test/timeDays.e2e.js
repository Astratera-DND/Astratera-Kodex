/** Milestone days: start / length / end in the editor (any two give the third), major events, day labels on the axis, the playhead's day counters, a day sample by click, and zoom around the sample / playhead (milestones and history). */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-days-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 800 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const ids = await page.evaluate(async () => {
    const tl = window.cx.tl.timelines.find((t) => t.kind === "campaign"); const t0 = tl.tracks[0].id;
    const mk = (title, at, x = {}) => window.cx.saveEvent({ timeline: tl.id, track: t0, title, at, pages: [], kinds: ["normal"], ...x });
    const a = await mk("Landing", 1, { day: 0, len: 0, major: true }), t = await mk("Travel", 2, { day: 0, len: 14 }), c = await mk("Camp", 3), n = await mk("Arrival", 4, { day: 25 }), r = await mk("Rift", 5, { day: 30, major: true });
    await window.cxApi.timelineSave(tl.id, { current: c.id }); await window.cx.refreshTimelines(); return { tl: tl.id, t0, a: a.id, t: t.id, c: c.id, n: n.id, r: r.id };
  });
  await page.evaluate((id) => { try { localStorage.setItem("cx.tl.panel", "1"); } catch {} window.codexApp.openPage("timeline:" + id); }, ids.tl); await page.waitForSelector(".cx-tl-ev"); await page.waitForTimeout(400);
  check("with days the milestones start in the Days view", (await page.$(".cx-tl-canvas.is-scaled")) !== null, ""); await page.click('[data-scale="0"]'); await page.waitForTimeout(300);
  // ---- axis, playhead, header, panel
  const axis = await page.$$eval(".cx-tl-tick", (t) => t.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  check("the axis shows the days next to the index", axis[0] === "#1Day 0" && axis[1] === "#2Day 0–14" && axis[2] === "#3" && /^#4Day 25/.test(axis[3]) && /\+11d/.test(axis[3]), JSON.stringify(axis));
  const play = await page.$eval("[data-play]", (p) => p.textContent.trim()); check("the playhead on an untimed milestone shows what is known (at least)", /Day 14\+/.test(play), play);
  const sub = await page.$eval(".cx-tlv-sub", (e) => e.textContent); check("header: days since the beginning and since the last major event", /14\+ days since the beginning · 14\+ days since “Landing”/.test(sub), sub);
  const side = await page.$eval(".cx-side-days", (e) => e.textContent); check("the Today panel shows the same", /Day 14\+/.test(side) && /since “Landing”/.test(side), side);
  const card = await page.$eval(`.cx-tl-ev[data-id="${ids.t}"] .cx-tl-ev-when`, (e) => e.textContent); check("cards show their days", /Day 0–14/.test(card), card);
  // moving the playhead to a timed milestone
  await page.evaluate(async (ids) => { await window.cxApi.timelineSave(ids.tl, { current: ids.r }); await window.cx.refreshTimelines(); }, ids); await page.evaluate((id) => window.codexApp.openPage("timeline:" + id), ids.tl); await page.waitForTimeout(500);
  const sub2 = await page.$eval(".cx-tlv-sub", (e) => e.textContent); check("on the major event: 0 days since it, 30 since the beginning", /30 days since the beginning · 0 days since “Rift”/.test(sub2), sub2);
  // ---- editor: any two give the third
  await page.click('[data-a="add"]'); await page.waitForSelector(".cx-ev");
  const fill = async (n, v) => { await page.fill(`.cx-ev input[name="${n}"]`, v); };
  await fill("dstart", "40"); await fill("dlen", "2 weeks"); await page.waitForTimeout(100);
  let vals = await page.evaluate(() => ["dstart", "dlen", "dend"].map((n) => document.querySelector(`.cx-ev input[name="${n}"]`).value + (document.querySelector(`.cx-ev input[name="${n}"]`).classList.contains("is-derived") ? "*" : "")));
  check("start + length -> end is calculated", vals.join("|") === "40|2 weeks|54*", vals.join("|"));
  await fill("dend", "60"); await page.waitForTimeout(100);
  vals = await page.evaluate(() => ["dstart", "dlen", "dend"].map((n) => document.querySelector(`.cx-ev input[name="${n}"]`).value + (document.querySelector(`.cx-ev input[name="${n}"]`).classList.contains("is-derived") ? "*" : "")));
  check("typing the end changes the one typed longest ago (the start)", vals[2] === "60" && vals[0] === "46*" , vals.join("|"));
  await fill("dstart", "40"); await fill("dlen", ""); await page.press('.cx-ev input[name="dlen"]', "Tab"); await page.waitForTimeout(100);
  vals = await page.evaluate(() => ["dstart", "dlen", "dend"].map((n) => document.querySelector(`.cx-ev input[name="${n}"]`).value));
  check("emptied length: it is calculated from start and end again", vals[0] === "40" && vals[2] === "60" && vals[1] === "20", vals.join("|"));
  await page.fill('.cx-ev input[name="title"]', "Siege"); await page.check('.cx-ev input[name="major"]'); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(600);
  const siege = await page.evaluate(() => { const e = window.cx.tl.events.find((x) => x.title === "Siege"); return e && [e.day, e.len, e.dayEnd, e.major]; }); check("the event keeps start, length, end and the major flag", JSON.stringify(siege) === "[40,20,60,true]", JSON.stringify(siege));
  await page.click('[data-a="add"]'); await page.waitForSelector(".cx-ev"); await fill("dstart", "xyz"); await page.fill('.cx-ev input[name="title"]', "Bad"); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(300);
  check("unreadable days are refused", (await page.$(".cx-ev")) !== null && !(await page.evaluate(() => window.cx.tl.events.some((x) => x.title === "Bad"))), "");
  await page.click('.cx-ev [data-act="cancel"]'); await page.waitForTimeout(200);
  // ---- sample by click + zoom anchor (milestones)
  await page.evaluate(async (ids) => { await window.cxApi.timelineSave(ids.tl, { current: ids.a }); await window.cx.refreshTimelines(); }, ids); await page.evaluate((id) => window.codexApp.openPage("timeline:" + id), ids.tl); await page.waitForTimeout(500);
  const nowX = () => page.$eval(".cx-tl-now", (n) => Math.round(n.getBoundingClientRect().left));
  const sc = await page.$(".cx-tl-scroll"); const bx = await sc.boundingBox(); const zoomAt = async (x, dy) => { await page.mouse.move(bx.x + x, bx.y + 250); await page.keyboard.down("Control"); await page.mouse.wheel(0, dy); await page.keyboard.up("Control"); await page.waitForTimeout(300); };
  const n0 = await nowX(); await zoomAt(700, -120); const n1 = await nowX(); check("milestones zoom around the playhead (the mouse is elsewhere)", Math.abs(n1 - n0) <= 2, n0 + " -> " + n1);
  const wide = await page.$eval(".cx-tl-tick:nth-child(2)", (e) => e.style.left); check("zooming in widened the columns", parseFloat(wide) > 190 + 24, wide);
  await page.mouse.move(bx.x + 620, bx.y + 250); await page.waitForTimeout(200);
  const hv = await page.$eval(".cx-tl-hover", (h) => ({ hidden: h.hidden, t: h.textContent })); check("the day under the cursor is shown", !hv.hidden && /Day/.test(hv.t), JSON.stringify(hv));
  await page.mouse.click(bx.x + 620, bx.y + 250); await page.waitForTimeout(300);
  const pin = await page.$$eval(".cx-tl-pin-lab", (p) => p.map((x) => x.textContent)); check("a click pins a day sample", pin.length === 1 && /Day/.test(pin[0]), JSON.stringify(pin));
  const pinX = () => page.$eval(".cx-tl-pin", (n) => Math.round(n.getBoundingClientRect().left));
  const p0 = await pinX(); await zoomAt(900, 120); const p1 = await pinX(); check("with a sample set, zooming keeps the sample in place", Math.abs(p1 - p0) <= 2, p0 + " -> " + p1);
  await page.click("[data-unpin]"); await page.waitForTimeout(300); check("× removes the sample", (await page.$$(".cx-tl-pin")).length === 0, "");
  // ---- history zoom follows the playhead (now) / the sample
  await page.click(".cx-tlv-tab:has-text('Universe history')"); await page.waitForSelector(".cx-tl-now"); await page.waitForTimeout(400);
  await page.evaluate(async () => { const tl = window.cx.tl.timelines.find((t) => t.kind === "history"); await window.cx.saveEvent({ timeline: tl.id, track: tl.tracks[0].id, title: "Old war", at: -900, to: -700, pages: [], kinds: ["normal"] }); await window.cx.saveEvent({ timeline: tl.id, track: tl.tracks[0].id, title: "Recent", at: -20, pages: [], kinds: ["normal"] }); });
  await page.evaluate(() => window.codexApp.openPage("timeline:" + window.cx.tl.timelines.find((t) => t.kind === "history").id)); await page.waitForTimeout(500);
  const h0 = await nowX(); await zoomAt(300, -120); const h1 = await nowX(); check("history zooms around now", Math.abs(h1 - h0) <= 2, h0 + " -> " + h1);
  const box2 = await (await page.$(".cx-tl-scroll")).boundingBox(); await page.mouse.click(box2.x + 500, box2.y + 250); await page.waitForTimeout(300);
  const hp0 = await pinX(); await zoomAt(box2.width - 200, -120); const hp1 = await pinX(); check("history: with a marker set it zooms around the marker", Math.abs(hp1 - hp0) <= 2, hp0 + " -> " + hp1);
  // ---- only a length: the milestone starts where the one before it ends (day 0 -> 14), the next one is at least day 14
  await page.evaluate(async () => { const tl = window.cx.tl.timelines.find((t) => t.kind === "campaign"); for (const e of window.cx.tl.events.filter((x) => x.timeline === tl.id)) await window.cxApi.eventDelete(e.id); const t0 = tl.tracks[0].id;
    const mk = (title, at, x = {}) => window.cx.saveEvent({ timeline: tl.id, track: t0, title, at, pages: [], kinds: ["normal"], ...x });
    await mk("Escape", 1, { day: 0, major: true }); const tr = await mk("Journey", 2, { len: 14 }); const ar = await mk("Arrival", 3); await window.cxApi.timelineSave(tl.id, { current: ar.id }); await window.cx.refreshTimelines(); });
  await page.click(".cx-tlv-tab:has-text('Campaign')"); await page.waitForTimeout(500);
  const jw = await page.$eval('.cx-tl-ev:has-text("Journey") .cx-tl-ev-when', (e) => e.textContent); check("a length-only milestone shows the days it implies", /Day 0–14/.test(jw), jw);
  const ph = await page.$eval("[data-play]", (p) => p.textContent.trim()); const hs = await page.$eval(".cx-tlv-sub", (e) => e.textContent);
  check("the playhead after it shows at least day 14", /Day 14\+/.test(ph) && /14\+ days since the beginning · 14\+ days since “Escape”/.test(hs), ph + " | " + hs);
  const ax = await page.$$eval(".cx-tl-tick", (t) => t.map((x) => x.textContent.replace(/\s+/g, " ").trim())); check("the axis shows day 0–14 for the journey", /Day 0–14/.test(ax[1]), JSON.stringify(ax));
  // ---- the Position menu: "After: …" is a remembered link (starts when that event ends), it does not push a gap into the other tracks; Days view draws widths by days
  const S = await page.evaluate(async () => { const tl = window.cx.tl.timelines.find((t) => t.kind === "campaign"); for (const e of window.cx.tl.events.filter((x) => x.timeline === tl.id)) await window.cxApi.eventDelete(e.id);
    await window.cxApi.timelineSave(tl.id, { tracks: [tl.tracks[0], { id: "t2", name: "Scouts", color: "green" }], current: null }); await window.cx.refreshTimelines(); const t1 = tl.tracks[0].id;
    const mk = (title, at, track, x = {}) => window.cx.saveEvent({ timeline: tl.id, track, title, at, pages: [], kinds: ["normal"], ...x });
    const a = await mk("T1 E1", 1, t1, { len: 5 }), b = await mk("T1 E2", 2, t1, { len: 14, after: a.id }), c = await mk("T1 E3", 3, t1, { len: 3, after: b.id }); return { tl: tl.id, a: a.id, b: b.id, c: c.id }; });
  await page.evaluate((id) => window.codexApp.openPage("timeline:" + id), S.tl); await page.waitForSelector(".cx-tl-ev"); await page.waitForTimeout(400);
  const addVia = async (title, track, after, len) => { await page.click('[data-a="add"]'); await page.waitForSelector(".cx-ev"); await page.fill('.cx-ev input[name="title"]', title); await page.selectOption('.cx-ev select[name="track"]', track); await page.click('.cx-ev [data-pk="list"]'); await page.waitForSelector(".cx-pkdlg"); await page.click(`.cx-pkev[data-id="${after.slice(6)}"] [data-m="end"]`); await page.waitForTimeout(150); await page.fill('.cx-ev input[name="dlen"]', len); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(600); };
  await addVia("T2 E1", "t2", "after:" + S.a, "2"); const f1 = await page.evaluate(() => window.cx.tl.events.find((e) => e.title === "T2 E1"));
  const rk = await page.evaluate((S) => { const ev = window.cx.tl.events.filter((e) => e.timeline === S.tl); return { at: [...new Set(ev.map((e) => e.at))].length, b: ev.find((e) => e.id === S.b).at }; }, S);
  check("‘After’ on another track links it and joins the next column (no gap pushed into the other track)", f1.after === S.a && f1.at === rk.b && rk.at === 3, JSON.stringify({ after: f1.after, at: f1.at, b: rk.b, columns: rk.at }));
  await page.click('.cx-tl-ev:has-text("T2 E1")'); await page.waitForSelector(".cx-ev");
  const pos = await page.evaluate(() => { const sel = document.querySelector('.cx-ev select[name="pos"]'); return { v: sel.value, t: sel.options[sel.selectedIndex].textContent }; });
  check("editing it again still shows the link, not “keep position”", pos.v === "link" && /Linked/.test(pos.t) && /ends/.test(pos.t), JSON.stringify(pos));
  await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(500); const f1b = await page.evaluate(() => window.cx.tl.events.find((e) => e.title === "T2 E1")); check("saving it unchanged keeps link and place", f1b.after === S.a && f1b.at === f1.at, JSON.stringify(f1b.after));
  await addVia("T2 E2", "t2", "after:" + f1.id, "3"); const f2 = await page.evaluate(() => window.cx.tl.events.find((e) => e.title === "T2 E2")); check("a second event follows the first one of the track", f2.after === f1.id, f2.after);
  const days = await page.evaluate(() => Object.fromEntries(window.cx.tl.events.map((e) => [e.title, e.title])) && null); void days;
  await page.click('[data-scale="1"]'); await page.waitForTimeout(500);
  const g = await page.evaluate(() => { const w = (t) => { const n = [...document.querySelectorAll(".cx-tl-ev")].find((x) => x.textContent.includes(t)); const sp = document.querySelector(`.cx-tl-span[data-for="${n.dataset.id}"]`); return sp ? { l: parseFloat(sp.style.left), w: parseFloat(sp.style.width) } : null; }; return { e1: w("T1 E1"), e2: w("T1 E2"), f1: w("T2 E1"), f2: w("T2 E2"), ticks: [...document.querySelectorAll(".cx-tl-tick")].map((t) => t.textContent.trim()) }; });
  check("Days view: widths follow the days (14 days is 2.8 × 5 days)", g.e1 && g.e2 && Math.abs(g.e2.w / g.e1.w - 14 / 5) < 0.05, JSON.stringify(g));
  check("Days view: the Scouts start when T1 E1 ends and stay inside T1 E2", g.f1 && Math.abs(g.f1.l - g.e2.l) < 1 && g.f2.l >= g.f1.l + g.f1.w - 1 && g.f2.l + g.f2.w <= g.e2.l + g.e2.w + 1, JSON.stringify(g));
  check("Days view: the axis counts days", g.ticks.length > 2 && g.ticks.every((t) => /^Day /.test(t)), JSON.stringify(g.ticks));
  await page.click('[data-scale="0"]'); await page.waitForTimeout(300); const cols = await page.$$eval(".cx-tl-tick", (t) => t.map((x) => x.textContent.trim()[0])); check("Order view is still there (equal steps, #n)", cols.every((c) => c === "#"), JSON.stringify(cols));
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
