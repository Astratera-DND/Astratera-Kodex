/** Timeline: track rows carry a faint tint, history ranges are drawn exactly to scale at every zoom, "with text" cards fit their text (long ones fade, the arrow at the track name opens the whole row), the year under the cursor is shown and a click pins it. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-tlexact-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const LONG = Array.from({ length: 40 }, (_, i) => `<li>Zeile ${i + 1} mit etwas Text damit es lang wird</li>`).join("");
  const ids = await page.evaluate(async (LONG) => {
    const tl = window.cx.tl.timelines.find((t) => t.kind === "history"); const track = tl.tracks[0].id;
    const a = await window.cx.saveEvent({ timeline: tl.id, track, title: "Langer Krieg", at: -900, to: -700, pages: [], kinds: ["normal"], text: "<ul>" + LONG + "</ul>" });
    const c = await window.cx.saveEvent({ timeline: tl.id, track, title: "Kurzer Einschnitt", at: -300, to: -290, pages: [], kinds: ["normal"], text: "<p>kurz</p>" });
    return { tl: tl.id, a: a.id, c: c.id, track };
  }, LONG);
  await page.evaluate(() => { try { localStorage.removeItem("cx.tl.exp"); localStorage.setItem("cx.tl.text", "0"); } catch {} });
  await page.evaluate((id) => window.codexApp.openPage("timeline:" + id), ids.tl); await page.waitForSelector(".cx-tl-ev"); await page.waitForTimeout(400);
  // ---- tint
  const tint = await page.$eval(".cx-tl-lane", (l) => [getComputedStyle(l).backgroundColor, getComputedStyle(document.body).backgroundColor]); check("the track row has a tint", tint[0] !== "rgba(0, 0, 0, 0)" && tint[0] !== tint[1], tint.join(" vs "));
  // ---- exact width at several zooms: the true extent strip = years × px-per-year
  const ppuOf = async () => page.evaluate((id) => { const e = [...document.querySelectorAll(".cx-tl-span")]; const a = document.querySelector(`.cx-tl-span[data-for="${id.a}"]`); return a ? parseFloat(a.style.width) / 200 : 0; }, ids);
  const widths = [];
  for (let i = 0; i < 5; i++) {
    const r = await page.evaluate((id) => { const a = document.querySelector(`.cx-tl-span[data-for="${id.a}"]`), c = document.querySelector(`.cx-tl-span[data-for="${id.c}"]`); return { a: a && a.getBoundingClientRect().width, c: c && c.getBoundingClientRect().width, ax: a && a.getBoundingClientRect().left, cx: c && c.getBoundingClientRect().left }; }, ids);
    widths.push(r); const ppu = r.a / 200;
    check(`zoom step ${i}: the 200-year span is 200 × ppu wide`, Math.abs(r.a - 200 * ppu) < 0.6, JSON.stringify(r));
    check(`zoom step ${i}: the 10-year span is 10 × ppu wide (min 3px)`, Math.abs(r.c - Math.max(10 * ppu, 3)) < 0.6, JSON.stringify(r) + " ppu " + ppu);
    check(`zoom step ${i}: the distance between the starts is 600 years × ppu`, Math.abs((r.cx - r.ax) - 600 * ppu) < 0.8, JSON.stringify(r));
    const box = await page.$(".cx-tl-scroll").then((e) => e.boundingBox());
    await page.mouse.move(box.x + 400, box.y + 200); await page.keyboard.down("Control"); await page.mouse.wheel(0, i < 3 ? 120 : -120); await page.keyboard.up("Control"); await page.waitForTimeout(250);
  }
  check("zooming changed the scale", Math.abs(widths[0].a - widths[2].a) > 1, JSON.stringify(widths.map((w) => w.a)));
  // ---- year cursor + pin
  const sc = await page.$(".cx-tl-scroll"); const bx = await sc.boundingBox();
  await page.mouse.move(bx.x + 600, bx.y + 150); await page.waitForTimeout(150);
  const hv = await page.$eval(".cx-tl-hover", (h) => ({ hidden: h.hidden, t: h.textContent })); check("the year under the cursor is shown", !hv.hidden && /\d/.test(hv.t), JSON.stringify(hv));
  await page.mouse.click(bx.x + 600, bx.y + 150); await page.waitForTimeout(250);
  const pin = await page.$$eval(".cx-tl-pin-lab", (p) => p.map((x) => x.textContent)); check("a click pins the year", pin.length === 1 && /\d/.test(pin[0]), JSON.stringify(pin));
  await page.click("[data-unpin]"); await page.waitForTimeout(250); check("× removes the marker", (await page.$$(".cx-tl-pin")).length === 0, "");
  // ---- with text
  await page.click('[data-text="1"]'); await page.waitForTimeout(500);
  const h1 = await page.evaluate((id) => { const n = document.querySelector(`.cx-tl-ev[data-id="${id.a}"]`); return { h: n.getBoundingClientRect().height, cut: n.classList.contains("is-cut") }; }, ids);
  check("a long text is cut (fades) at the cap", h1.cut && h1.h <= 232 && h1.h > 120, JSON.stringify(h1));
  const sh = await page.evaluate((id) => { const n = document.querySelector(`.cx-tl-ev[data-id="${id.c}"]`); return { h: n.getBoundingClientRect().height, cut: n.classList.contains("is-cut"), ov: n.scrollHeight - n.clientHeight }; }, ids);
  check("a short text is not cut and shows fully", !sh.cut && sh.ov <= 1, JSON.stringify(sh));
  const title = await page.$eval(`.cx-tl-ev[data-id="${ids.c}"] .cx-tl-ev-title`, (t) => t.scrollHeight <= t.clientHeight + 1); check("the title is not cut off", title, "");
  const arrow = await page.$(".cx-tl-lane-x"); check("the track has an expand arrow", arrow && !(await arrow.evaluate((a) => a.hidden)), "");
  const laneH1 = await page.$eval(".cx-tl-lane", (l) => l.getBoundingClientRect().height);
  await arrow.click(); await page.waitForTimeout(300);
  const h2 = await page.evaluate((id) => { const n = document.querySelector(`.cx-tl-ev[data-id="${id.a}"]`); return { h: n.getBoundingClientRect().height, cut: n.classList.contains("is-cut"), ov: n.scrollHeight - n.clientHeight }; }, ids);
  const laneH2 = await page.$eval(".cx-tl-lane", (l) => l.getBoundingClientRect().height);
  check("the arrow expands the whole row", !h2.cut && h2.h > h1.h + 100 && h2.ov <= 1 && laneH2 > laneH1, JSON.stringify({ h1, h2, laneH1, laneH2 }));
  await (await page.$(".cx-tl-lane-x")).click(); await page.waitForTimeout(300);
  check("and folds it again", (await page.$eval(`.cx-tl-ev[data-id="${ids.a}"]`, (n) => n.classList.contains("is-cut"))), "");
  // ---- ranges: the row stays in view, each range reaches down through all tracks
  await page.evaluate(async (id) => { await fetch("/api/timelines/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ranges: [{ id: "r1", name: "Zeitalter der Stille", from: -800, to: -400, color: "blue" }] }) }); await window.cx.refreshTimelines(); }, ids.tl); await page.waitForTimeout(500);
  const rg = await page.evaluate(() => { const col = document.querySelector(".cx-tl-rcol"), bar = document.querySelector(".cx-tl-range"), row = document.querySelector(".cx-tl-ranges"), cv = document.querySelector(".cx-tl-canvas"); if (!col || !bar) return null; const c = col.getBoundingClientRect(), b = bar.getBoundingClientRect(), v = cv.getBoundingClientRect(); return { dl: Math.abs(c.left - b.left), dw: Math.abs(c.width - b.width), toBottom: Math.abs(c.bottom - v.bottom) < 2, sticky: getComputedStyle(row).position }; });
  check("a range has a column through all tracks, as wide as the range", rg && rg.dl < 1.5 && rg.dw < 1.5 && rg.toBottom, JSON.stringify(rg));
  check("the Ranges row is pinned below the axis", rg && rg.sticky === "sticky", JSON.stringify(rg));
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\ntimeline exact ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
