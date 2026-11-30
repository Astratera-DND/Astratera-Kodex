/** Timeline subtracks: a track can have several rows (campaign and history), each with its own default shade of the track colour, a name, an own colour; events sit in a row; Tracks… edits them; edit mode drags between rows. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-subs-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  for (const kind of ["campaign", "history"]) {
    const ids = await page.evaluate(async (kind) => {
      const tl = window.cx.tl.timelines.find((t) => t.kind === kind); const t0 = tl.tracks[0];
      await window.cxApi.timelineSave(tl.id, { tracks: tl.tracks.map((t) => (t.id === t0.id ? { ...t, subs: [{ id: "s1", name: "Heist" }, { id: "s2", name: "Chase", color: "#aa3366" }] } : t)) }); await window.cx.refreshTimelines();
      const at = kind === "campaign" ? [1, 2, 3, 4] : [-40, -30, -20, -10];
      const a = await window.cx.saveEvent({ timeline: tl.id, track: t0.id, title: "Main A", at: at[0], pages: [], kinds: ["normal"] });
      const c = await window.cx.saveEvent({ timeline: tl.id, track: t0.id, sub: "s1", title: "Sub one", at: at[1], pages: [], kinds: ["normal"] });
      const d = await window.cx.saveEvent({ timeline: tl.id, track: t0.id, sub: "s2", title: "Sub two", at: at[2], pages: [], kinds: ["normal"] });
      const e = await window.cx.saveEvent({ timeline: tl.id, track: t0.id, sub: "s1", title: "Sub one B", at: at[2], pages: [], kinds: ["normal"] });
      return { tl: tl.id, t0: t0.id, a: a.id, c: c.id, d: d.id, e: e.id };
    }, kind);
    await page.evaluate((id) => window.codexApp.openPage("timeline:" + id), ids.tl); await page.waitForSelector(".cx-tl-ev"); await page.waitForTimeout(400);
    const info = await page.evaluate((ids) => {
      const lane = document.querySelector(`.cx-tl-lane[data-track="${ids.t0}"]`); const ev = (id) => lane.querySelector(`.cx-tl-ev[data-id="${id}"]`);
      return { bands: lane.querySelectorAll(".cx-tl-band").length, subs: [...lane.querySelectorAll(".cx-tl-sub")].map((x) => x.textContent.replace(/^[▾▸]/, "").trim()), rows: [ids.a, ids.c, ids.d].map((i) => Number(ev(i).dataset.row)), tops: [ids.a, ids.c, ids.d].map((i) => parseFloat(ev(i).style.top)), colors: [ids.a, ids.c, ids.d].map((i) => ev(i).style.getPropertyValue("--tc")), sameRow: Number(ev(ids.c).dataset.row) === Number(ev(ids.e).dataset.row) };
    }, ids);
    check(`${kind}: one band per row group (main + 2 subs)`, info.bands === 3, JSON.stringify(info));
    check(`${kind}: the subtracks are labelled in order`, JSON.stringify(info.subs) === JSON.stringify(["Heist", "Chase"]), JSON.stringify(info.subs));
    check(`${kind}: every group has its own row, in order`, info.rows[0] < info.rows[1] && info.rows[1] < info.rows[2] && info.tops[0] < info.tops[1] && info.tops[1] < info.tops[2], JSON.stringify(info));
    check(`${kind}: events of one subtrack share its row`, info.sameRow, JSON.stringify(info));
    check(`${kind}: default sub colour is a shade of the track colour, a set colour wins`, /color-mix/.test(info.colors[1]) && !/color-mix/.test(info.colors[0]) && info.colors[2] === "#aa3366", JSON.stringify(info.colors));
    // ---- the event editor offers the rows
    await page.click(`.cx-tl-ev[data-id="${ids.c}"]`); await page.waitForSelector(".cx-ev");
    const ed = await page.evaluate(() => { const f = document.querySelector(".cx-ev"); const sel = f.querySelector('select[name="sub"]'); return { shown: !f.querySelector(".cx-ev-subf").hidden, val: sel.value, opts: [...sel.options].map((o) => o.textContent) }; });
    check(`${kind}: editor shows the subtrack picker with the current row`, ed.shown && ed.val === "s1" && ed.opts.join("|") === "Main row|Heist|Chase", JSON.stringify(ed));
    await page.selectOption('.cx-ev select[name="sub"]', "s2"); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(500);
    const moved = await page.evaluate((ids) => window.cx.tl.events.find((e) => e.id === ids.c).sub, ids); check(`${kind}: changing the row in the editor saves it`, moved === "s2", moved);
    // ---- Tracks… dialog: rename, new subtrack with an automatic shade, reorder, remove
    await page.click('[data-a="settings"]'); await page.waitForSelector(".cx-tr-list");
    const before = await page.$$eval(".cx-sub-row", (r) => r.length); check(`${kind}: dialog lists the subtracks`, before === 2, before);
    await page.fill('.cx-sub-row[data-j="0"] [data-a="sname"]', "Heist II");
    await page.click('[data-a="sadd"][data-i="0"]'); await page.waitForTimeout(100);
    const after = await page.$$eval(".cx-sub-row", (r) => r.length); check(`${kind}: + Subtrack adds a row`, after === 3, after);
    { const bb = await (await page.$('.cx-sub-row[data-j="2"] .cx-grip')).boundingBox(); const x = bb.x + bb.width / 2, y = bb.y + bb.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y - 25, { steps: 4 }); await page.mouse.move(x, y - 55, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(150); } // drag the grip up
    const order = await page.$$eval('.cx-sub-row [data-a="sname"]', (i) => i.map((x) => x.value)); check(`${kind}: subtracks can be moved`, order[1] !== "Chase" && order[2] === "Chase", JSON.stringify(order));
    await page.fill('.cx-sub-row[data-j="1"] [data-a="sname"]', "Fresh"); await page.$eval('.cx-sub-row[data-j="1"] [data-a="sshade"]', (i) => { i.value = "30"; i.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(600);
    const saved = await page.evaluate((ids) => window.cx.timeline(ids.tl).tracks.find((t) => t.id === ids.t0).subs, ids);
    check(`${kind}: names, order and brightness are saved`, saved.length === 3 && saved[0].name === "Heist II" && saved[1].name === "Fresh" && saved[1].shade === 0.3 && saved[2].id === "s2" && saved[2].color === "#aa3366", JSON.stringify(saved));
    // ---- edit mode: drop an event on another row
    await page.click('[data-a="edit"]'); await page.waitForTimeout(300);
    const box = await page.evaluate((ids) => { const lane = document.querySelector(`.cx-tl-lane[data-track="${ids.t0}"]`); const n = lane.querySelector(`.cx-tl-ev[data-id="${ids.a}"]`).getBoundingClientRect(); const bands = [...lane.querySelectorAll(".cx-tl-band")].map((x) => { const r = x.getBoundingClientRect(); return { sub: x.dataset.sub, y: r.top + r.height / 2 }; }); return { x: n.left + n.width / 2, y: n.top + n.height / 2, bands }; }, ids);
    const target = box.bands.find((x) => x.sub === saved[1].id);
    await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.move(box.x + 6, box.y + 10, { steps: 3 }); await page.mouse.move(box.x + 6, target.y, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(600);
    const dropped = await page.evaluate((ids) => window.cx.tl.events.find((e) => e.id === ids.a).sub, ids); check(`${kind}: dragging an event onto a subtrack row moves it there`, dropped === saved[1].id, dropped);
    await page.click('[data-a="edit"]'); await page.waitForTimeout(200);
    // ---- removing a subtrack sends its events back to the main row
    await page.click('[data-a="settings"]'); await page.waitForSelector(".cx-tr-list"); await page.click('.cx-sub-row[data-j="1"] [data-a="sdel"]'); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(600);
    const back = await page.evaluate((ids) => window.cx.tl.events.find((e) => e.id === ids.a).sub, ids); check(`${kind}: removing a subtrack returns its events to the main row`, back === null, back);
  }
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
