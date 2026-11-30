/** Colours (player orange, rumor purple), hide / fold rows (Rows menu), the Today panel (time order, fading, filters, by track), picking the event to follow (on the timeline / list) incl. the start-day exclusion, drag order in Tracks. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-view-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1500, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const S = await page.evaluate(async () => {
    const tl = window.cx.tl.timelines.find((t) => t.kind === "campaign"); for (const e of window.cx.tl.events.filter((x) => x.timeline === tl.id)) await window.cxApi.eventDelete(e.id);
    await window.cxApi.timelineSave(tl.id, { tracks: [{ id: "a", name: "Party", color: "blue", subs: [{ id: "s1", name: "Side", shade: 0.2 }] }, { id: "b", name: "Enemy", color: "red", subs: [] }, { id: "c", name: "Players", color: "green", type: "player" }], current: null }); await window.cx.refreshTimelines();
    const mk = (title, at, track, x = {}) => window.cx.saveEvent({ timeline: tl.id, track, title, at, pages: [], kinds: ["normal"], ...x });
    const e1 = await mk("One", 1, "a", { day: 0, len: 5 }), e2 = await mk("Two", 2, "a", { day: 5, len: 5 }), e3 = await mk("Three", 3, "a", { day: 10, len: 5 }), r = await mk("Rumor", 4, "b", { day: 8, len: 4, kinds: ["rumor"] }), p = await mk("Plr", 5, "c", { day: 9, len: 6, kinds: ["player"] }), sd = await mk("Sidequest", 6, "a", { day: 2, len: 2, sub: "s1" }), late = await mk("Late", 7, "b", { day: 20, len: 2 }), x = await mk("Rank after", 8, "b", { day: 7, len: 1 });
    await window.cxApi.timelineSave(tl.id, { current: e3.id, currentDay: 11 }); await window.cx.refreshTimelines(); return { tl: tl.id, e1: e1.id, e2: e2.id, e3: e3.id, r: r.id, p: p.id, sd: sd.id, late: late.id, x: x.id };
  });
  await page.evaluate((id) => { try { localStorage.setItem("cx.tl.panel", "1"); } catch {} window.codexApp.openPage("timeline:" + id); }, S.tl); await page.waitForSelector(".cx-tl-ev"); await page.waitForTimeout(500);
  // ---- colours
  const col = await page.evaluate(() => ({ p: getComputedStyle(document.documentElement).getPropertyValue("--k-player").trim(), r: getComputedStyle(document.documentElement).getPropertyValue("--k-rumor").trim(), bw: (() => { const e = document.createElement("span"); e.className = "cx-band"; document.body.appendChild(e); const w = getComputedStyle(e).width; e.remove(); return w; })() }));
  check("player orange, rumor magenta (#cc18ac), bands wider", col.p === "#d9a21b" && col.r === "#cc18ac" && col.bw === "9px", JSON.stringify(col));
  // ---- Today panel: now / earlier, sorted by days, faded
  const side = await page.$$eval(".cx-side-it", (n) => n.map((x) => ({ t: x.querySelector(".cx-side-t").textContent.replace(/\s+/g, " ").trim(), now: x.classList.contains("is-now"), f: x.style.getPropertyValue("--f") })));
  const names = side.map((x) => x.t.replace(/^[^A-Za-z]+/, ""));
  check("Today panel: Day 11 – what runs now first (player, rumor, normal), then the past newest first by days", JSON.stringify(names.slice(0, 3)) === JSON.stringify(["Plr", "Rumor", "Three"]) && names.indexOf("Two") > 2 && names.indexOf("Two") < names.indexOf("Rank after") && names.indexOf("Rank after") < names.indexOf("One") && names.indexOf("One") < names.indexOf("Sidequest"), JSON.stringify(names));
  check("…the rank-wise later but earlier-in-time event shows as past (by days)", names.includes("Rank after") && !names.includes("Late"), JSON.stringify(names));
  const fades = side.filter((x) => !x.now).map((x) => Number(x.f)); check("older entries fade", fades.length >= 2 && fades[0] > fades[fades.length - 1] && side.filter((x) => x.now).every((x) => x.f === "1"), JSON.stringify(side));
  await page.click('[data-sf="players"]'); await page.waitForTimeout(150); check("filter: players only", (await page.$$eval(".cx-side-it", (n) => n.length)) === 1, "");
  await page.click('[data-sf="players"]'); await page.click('[data-sf="now"]'); await page.waitForTimeout(150); const nowN = await page.$$eval(".cx-side-it", (n) => n.length); check("filter: now only", nowN === 3, nowN);
  await page.click('[data-sf="now"]'); await page.click('[data-sf="newest"]'); await page.waitForTimeout(150); const newest = await page.$$eval(".cx-side-it", (n) => n.length); check("filter: newest per track (one per track that has something)", newest === 3, newest);
  await page.click('[data-sf="newest"]'); await page.fill(".cx-side-q", "side"); await page.waitForTimeout(150); const q = await page.$$eval(".cx-side-it .cx-side-t", (n) => n.map((x) => x.textContent.trim())); check("text filter", q.length === 1 && /Sidequest/.test(q[0]), JSON.stringify(q)); await page.fill(".cx-side-q", "");
  await page.click('[data-sv="track"]'); await page.waitForTimeout(200); const grp = await page.$$eval(".cx-side-gh", (n) => n.map((x) => x.textContent.replace(/\s+/g, " ").trim())); check("by track: a group per track with counts", grp.length === 3 && /^▾\s*Party/.test(grp[0]) && /Players/.test(grp[2]), JSON.stringify(grp));
  await page.click('.cx-side-gh[data-gf="a"]'); await page.waitForTimeout(150); check("a group can be folded", (await page.$$('.cx-side-grp[data-g="a"] .cx-side-it')).length === 0, ""); await page.click('.cx-side-gh[data-gf="a"]'); await page.click('[data-sv="time"]');
  // ---- hide / fold rows
  await page.click('[data-a="rows"]'); await page.waitForSelector(".cx-rowsmenu"); const rows = await page.$$eval(".cx-rm-row", (n) => n.map((x) => x.dataset.k)); check("Rows menu lists tracks and subtracks", JSON.stringify(rows) === JSON.stringify(["a", "a/s1", "b", "c"]), JSON.stringify(rows));
  await page.click('.cx-rm-row[data-k="b"] [data-a="eye"]'); await page.waitForTimeout(250);
  check("hiding a track removes its lane", (await page.$$('.cx-tl-lane[data-track="b"]')).length === 0 && (await page.$$('.cx-tl-lane')).length === 2, "");
  const names2 = await page.$$eval(".cx-side-it .cx-side-t", (n) => n.map((x) => x.textContent.replace(/\s+/g, " ").trim())); check("…and its events leave the Today panel", !names2.some((x) => /Rumor|Rank after/.test(x)), JSON.stringify(names2));
  await page.click('.cx-rm-row[data-k="a/s1"] [data-a="eye"]'); await page.waitForTimeout(250); check("hiding a subtrack removes its row", (await page.$$('.cx-tl-band.is-sub')).length === 0 && (await page.$$eval(".cx-tl-ev", (n) => n.every((x) => !x.textContent.includes("Sidequest")))), "");
  check("the Rows button shows the number hidden", /2 hidden/.test(await page.textContent('[data-a="rows"]')), await page.textContent('[data-a="rows"]'));
  await page.click('.cx-rm-row[data-k="c"] [data-a="fold"]'); await page.waitForTimeout(250);
  const mini = await page.$$eval('.cx-tl-lane[data-track="c"] .cx-tl-ev.is-mini', (n) => n.length); const lh = await page.$eval('.cx-tl-lane[data-track="c"]', (e) => e.getBoundingClientRect().height); check("a folded track is a thin lane with small markers", mini === 1 && lh < 60, mini + " " + lh);
  await page.click(".cx-rm-foot [data-a=showall]"); await page.click(".cx-rm-foot [data-a=unfoldall]"); await page.keyboard.press("Escape"); await page.waitForTimeout(250); check("Show all / Expand all restore everything", (await page.$$(".cx-tl-lane")).length === 3 && (await page.$$(".cx-tl-ev.is-mini")).length === 0, "");
  await page.click('.cx-tl-lane[data-track="a"] .cx-tl-lane-label .cx-tl-fold'); await page.waitForTimeout(200); check("the arrow at a track name folds it", (await page.$$('.cx-tl-lane[data-track="a"] .cx-tl-ev.is-mini')).length >= 3, ""); await page.click('.cx-tl-lane[data-track="a"] .cx-tl-lane-label .cx-tl-fold'); await page.waitForTimeout(200);
  // ---- editor: pick the event to follow; the link and the start day exclude each other
  await page.click('[data-a="add"]'); await page.waitForSelector(".cx-ev"); await page.fill('.cx-ev input[name="title"]', "Follower"); await page.fill('.cx-ev input[name="dstart"]', "3");
  await page.click('.cx-ev [data-pk="tl"]'); await page.waitForSelector(".cx-pickbar"); const hidden = await page.$eval(".cx-modal-wrap", (e) => getComputedStyle(e).display); check("picking on the timeline hides the window and shows a bar", hidden === "none", hidden);
  await page.click('.cx-tl-ev:has-text("Two")'); await page.waitForSelector("text=Starts when it starts"); const items = await page.$$eval("text=Starts when", (n) => n.map((x) => x.textContent.trim())); check("then it asks: when it ends / when it starts", items.some((t) => /ends/.test(t)) && items.some((t) => /starts/.test(t)), JSON.stringify(items.slice(0, 4)));
  await page.getByText("Starts when it ends", { exact: true }).first().click(); await page.waitForTimeout(250);
  const st1 = await page.evaluate(() => ({ pos: document.querySelector('.cx-ev select[name="pos"]').value, txt: document.querySelector('.cx-ev select[name="pos"]').selectedOptions[0].textContent, s: document.querySelector('.cx-ev input[name="dstart"]').value }));
  check("the link replaces the start day (it is cleared)", st1.pos === "link" && /Two/.test(st1.txt) && st1.s === "", JSON.stringify(st1));
  await page.fill('.cx-ev input[name="dstart"]', "40"); await page.waitForTimeout(100); const st2 = await page.evaluate(() => document.querySelector('.cx-ev select[name="pos"]').value); check("typing a start day removes the link", st2 !== "link", st2);
  await page.click('.cx-ev [data-pk="list"]'); await page.waitForSelector(".cx-pkdlg"); await page.fill(".cx-pkdlg input", "three"); check("the list is searchable", (await page.$$(".cx-pkev")).length === 1, ""); await page.locator(".cx-pkev", { hasText: "Three" }).locator('[data-m="start"]').click(); await page.waitForTimeout(150);
  await page.fill('.cx-ev input[name="dlen"]', "2"); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(500);
  const fo = await page.evaluate(() => window.cx.tl.events.find((e) => e.title === "Follower")); check("saved: follows the START of Three (with its length), no own start day", fo.after && fo.afterAt === "start" && fo.day == null && fo.len === 2, JSON.stringify(fo));
  const rs = await page.evaluate((S) => { const ev = window.cx.tl.events.filter((e) => e.timeline === S.tl); return ev.length; }, S); void rs;
  const resolved = await page.evaluate(() => { const T = null; return window.cx.eventsOf && true; }); void resolved;
  // until via the list
  await page.click('.cx-tl-ev:has-text("Follower")'); await page.waitForSelector(".cx-ev"); await page.click('.cx-ev [data-pu="list"]'); await page.waitForSelector(".cx-pkdlg"); await page.locator(".cx-pkev", { hasText: "Late" }).click(); await page.waitForTimeout(150);
  check("Until shows the chosen event", /Late/.test(await page.textContent(".cx-ev-until-t")), await page.textContent(".cx-ev-until-t")); await page.click('.cx-ev [data-pu="clear"]'); check("…and can be cleared", (await page.textContent(".cx-ev-until-t")).trim() === "—", ""); await page.click('.cx-ev button[data-act="cancel"]'); await page.waitForTimeout(200);
  // ---- Tracks dialog: drag order
  await page.click('[data-a="settings"]'); await page.waitForSelector(".cx-tr-list"); check("no arrow buttons any more", (await page.$$('[data-a="up"], [data-a="down"], [data-a="sup"], [data-a="sdown"]')).length === 0, "");
  const grips = await page.$$eval(".cx-tr-row > .cx-grip", (n) => n.length); check("tracks have grips", grips === 3, grips);
  { const bb = await (await page.$('.cx-tr-block[data-i="0"] > .cx-tr-row > .cx-grip')).boundingBox(); const t2 = await (await page.$('.cx-tr-block[data-i="2"] > .cx-tr-row')).boundingBox(); const x = bb.x + bb.width / 2, y = bb.y + bb.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 40, { steps: 5 }); await page.mouse.move(x, t2.y + t2.height + 10, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(200); }
  const order = await page.$$eval('.cx-tr-row [data-a="name"]', (i) => i.map((x) => x.value)); const subsStay = await page.$$eval('.cx-tr-block', (bl) => bl.map((b) => b.querySelectorAll(".cx-sub-row").length)); check("dragging a track moves it with its subtracks", JSON.stringify(order) === JSON.stringify(["Enemy", "Players", "Party"]) && JSON.stringify(subsStay) === JSON.stringify([0, 0, 1]), JSON.stringify([order, subsStay]));
  await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(500); const tr = await page.evaluate((S) => window.cx.timeline(S.tl).tracks.map((t) => t.id), S); check("the order is saved", JSON.stringify(tr) === JSON.stringify(["b", "c", "a"]), JSON.stringify(tr));
  // ---- custom colours for player-related events and rumors (timeline settings)
  { await page.click('[data-a="settings"]'); await page.waitForSelector(".cx-kc-row");
    const sw = await page.$$eval(".cx-kc i", (n) => n.map((x) => getComputedStyle(x).backgroundColor)); check("settings show both colours", sw.length === 2 && sw[0] === "rgb(217, 162, 27)" && sw[1] === "rgb(204, 24, 172)", JSON.stringify(sw));
    check("Reset is off while the defaults are in use", await page.$eval('[data-a="kcreset"]', (b) => b.disabled), "");
    await page.click('[data-kc="rumor"]'); await page.waitForSelector(".cx-colorpop"); await page.$eval(".cx-colorpop [data-custom]", (i) => { i.value = "#12ab34"; i.dispatchEvent(new Event("change", { bubbles: true })); }); await page.waitForTimeout(150);
    await page.click('[data-kc="player"]'); await page.waitForSelector(".cx-colorpop"); await page.click('.cx-colorpop [data-c="blue"]'); await page.waitForTimeout(150);
    const mid = await page.$eval('[data-kc="rumor"] i', (x) => getComputedStyle(x).backgroundColor); check("a picked colour shows in the dialog", mid === "rgb(18, 171, 52)", mid);
    await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(600);
    const v = await page.evaluate(() => ({ p: getComputedStyle(document.documentElement).getPropertyValue("--k-player").trim(), r: getComputedStyle(document.documentElement).getPropertyValue("--k-rumor").trim(), s: window.cx.settings.kindColors }));
    check("saving applies the colours everywhere (CSS variables)", v.r === "#12ab34" && /^#[0-9a-f]{6}$/.test(v.p) && v.p !== "#d9a21b", JSON.stringify(v));
    const card = await page.evaluate(() => { const e = document.querySelector(".cx-tl-ev.k-rumor"); return e ? getComputedStyle(e).borderTopColor : null; }); check("a rumor card uses the new colour", card === "rgb(18, 171, 52)", card);
    await page.waitForTimeout(500); const saved = await page.evaluate(async () => (await (await fetch("/api/workspace")).json()).settings.kindColors); check("the colours are saved with the workspace", saved && saved.rumor === "#12ab34", JSON.stringify(saved));
    await page.click('[data-a="settings"]'); await page.waitForSelector(".cx-kc-row"); await page.click('[data-a="kcreset"]'); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(600);
    const back = await page.evaluate(() => ({ r: getComputedStyle(document.documentElement).getPropertyValue("--k-rumor").trim(), s: window.cx.settings.kindColors })); check("Reset brings back the defaults", back.r === "#cc18ac" && back.s === undefined, JSON.stringify(back)); }
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? "\n" + failed + " failed" : "all passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
