/** Timelines v0.9 in the browser: new-timeline dialog, delete, kinds, colours, playhead panel, ranges, edit mode, text density. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping timeline2 test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-tl2-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json()) }; }, [m, u, body]);
  const data = async () => await j("GET", "/api/timelines");
  const events = async () => (await data()).events;
  const seed = async (list) => { for (const e of list) await j("POST", "/api/events", { timeline: "campaign", track: "party", ...e }); await page.evaluate(() => window.cx.refreshTimelines()); };
  await seed([
    { title: "Arrival", at: 1, text: "The party lands on Kessel Station and meets the dock master." },
    { title: "Heist", at: 2, kinds: ["player"], text: "They plan a heist." },
    { title: "Whispers of a guild", at: 3, kinds: ["rumor"], text: "Dockers speak of a hidden guild." },
    { title: "Blackout", at: 4, to: 6, kinds: ["player", "rumor"] },
    { title: "Aftermath", at: 7 },
  ]);
  await page.click("[data-nav=timeline]"); await page.waitForSelector(".cx-tl-ev"); await page.waitForTimeout(300);

  // --- kinds are marked on the cards
  check("player and rumor events are marked with icons and classes", (await page.$$(".cx-tl-ev.k-player")).length === 2 && (await page.$$(".cx-tl-ev.k-rumor")).length === 2 && (await page.textContent(".cx-tl-ev.k-player")).includes("👥"));
  // --- the side panel needs a playhead
  check("the side panel asks for the playhead first", (await page.textContent(".cx-tlv-side")).includes("Drag the playhead"));
  const evs = await events(); const id = (t) => evs.find((e) => e.title === t).id;
  await j("PUT", "/api/timelines/campaign", { current: id("Whispers of a guild") }); await page.evaluate(() => window.cx.refreshTimelines()); await page.waitForTimeout(300);
  const side = await page.textContent(".cx-tlv-side");
  check("at 'Whispers' the panel lists the rumor, and (as the range runs later) not Blackout", side.includes("Whispers of a guild") && !side.includes("Blackout"), side);
  check("'Until today' lists earlier milestones, newest first", (await page.$$eval(".cx-side-it", (n) => n.map((x) => x.querySelector(".cx-side-t").textContent.trim()))).join("|").includes("Heist|Arrival"), await page.textContent(".cx-tlv-side"));
  // --- read checkbox
  await page.locator(".cx-side-it", { hasText: "Heist" }).locator(".cx-read").check(); await page.waitForTimeout(500);
  check("the read checkbox is stored on the event and darkens the item", (await events()).find((e) => e.title === "Heist").read === true && (await page.$$(".cx-side-it.is-read")).length === 1);
  // --- moving the playhead into the Blackout range
  { const pb = await (await page.$("[data-play]")).boundingBox(); const tgt = await (await page.locator(".cx-tl-ev", { hasText: "Blackout" }).boundingBox()); await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2); await page.mouse.down(); await page.mouse.move(tgt.x + 40, pb.y + 4, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(500); }
  const side2 = await page.textContent(".cx-tlv-side");
  check("dragging the playhead updates the panel: the Blackout (player + rumor) is valid now", side2.includes("Blackout") && (await data()).timelines.find((t) => t.id === "campaign").current === id("Blackout"), side2);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "timeline-panel.png") });
  // --- event editor: kinds + colour
  await page.click(".cx-tl-ev >> nth=0"); await page.waitForSelector(".cx-ev");
  await page.click('.cx-ev .cx-kind[data-k="rumor"]'); await page.click('.cx-ev [data-a="color"]'); await page.waitForSelector(".cx-colorpop"); await page.click('.cx-colorpop [data-c="red"]'); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(400);
  const arr = (await events()).find((e) => e.title === "Arrival"); check("type and colour are saved from the editor", arr.kinds.includes("rumor") && arr.kinds.includes("normal") && arr.color === "red", JSON.stringify(arr.kinds) + arr.color);
  check("the card uses the event colour", (await page.$eval('.cx-tl-ev[data-id="' + arr.id + '"]', (n) => n.style.getPropertyValue("--tc"))).includes("red"));
  await page.click(".cx-tl-ev >> nth=0"); await page.waitForSelector(".cx-ev"); await page.click('.cx-ev [data-a="color"]'); await page.waitForSelector(".cx-colorpop");
  await page.$eval('.cx-colorpop [data-custom]', (n) => { n.value = "#12ab34"; n.dispatchEvent(new Event("change", { bubbles: true })); }); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(400);
  check("a custom #rrggbb colour works", (await events()).find((e) => e.title === "Arrival").color === "#12ab34");
  // --- dropdown colours (no more white on white)
  await page.click('[data-a="add"]'); await page.waitForSelector(".cx-ev");
  const bg = await page.$eval('.cx-ev select[name="track"]', (n) => getComputedStyle(n).backgroundColor); const col = await page.$eval('.cx-ev select[name="track"]', (n) => getComputedStyle(n).color);
  const lum = (c) => { const m = c.match(/\d+/g).map(Number); return (m[0] + m[1] + m[2]) / 3; };
  check("dropdowns are dark with light text (" + bg + " / " + col + ")", lum(bg) < 90 && lum(col) > 150); await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  // --- text density
  const h0 = await page.$eval(".cx-tl-ev", (n) => n.offsetHeight); await page.click('[data-text="1"]'); await page.waitForTimeout(200);
  check("'With text' shows the text on the cards and makes them taller", (await page.textContent(".cx-tl-ev")).includes("The party lands") && (await page.$eval(".cx-tl-ev", (n) => n.offsetHeight)) > h0);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "timeline-text.png") });
  await page.click('[data-text="0"]'); await page.waitForTimeout(150);
  // --- ranges dialog, stacking
  await page.click('[data-a="ranges"]'); await page.waitForSelector(".cx-modal");
  await page.click('.cx-modal [data-a="add"]'); await page.keyboard.type("Act 1");
  await page.locator('.cx-rg-row').nth(0).locator('[data-a="to"]').selectOption({ index: 3 });
  await page.click('.cx-modal [data-a="add"]'); await page.keyboard.type("The Siege"); await page.locator('.cx-rg-row').nth(1).locator('[data-a="from"]').selectOption({ index: 2 }); await page.locator('.cx-rg-row').nth(1).locator('[data-a="to"]').selectOption({ index: 4 });
  await page.click('.cx-modal button[type="submit"]'); await page.waitForTimeout(500);
  const rg = (await data()).timelines.find((t) => t.id === "campaign").ranges; check("two ranges saved with start/end", rg.length === 2 && rg[0].name === "Act 1" && rg[1].name === "The Siege" && rg[0].to < rg[1].to, JSON.stringify(rg));
  const tops = await page.$$eval(".cx-tl-range", (n) => n.map((x) => parseFloat(x.style.top))); check("overlapping ranges are stacked on different rows", tops.length === 2 && tops[0] !== tops[1], tops.join());
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "timeline-ranges.png") });
  // --- edit mode: move, stretch
  await page.click('[data-a="edit"]'); await page.waitForSelector(".cx-tl-canvas.is-edit"); await page.waitForTimeout(200);
  const aft = (await events()).find((e) => e.title === "Aftermath"); const node = page.locator('.cx-tl-ev[data-id="' + aft.id + '"]');
  await node.scrollIntoViewIfNeeded(); const nb = await node.boundingBox(); await page.mouse.move(nb.x + nb.width / 2, nb.y + nb.height / 2); await page.mouse.down(); await page.mouse.move(nb.x + nb.width / 2 - 3 * 190, nb.y + nb.height / 2, { steps: 12 }); await page.mouse.up(); await page.waitForTimeout(500);
  const moved = (await events()); const a2 = moved.find((e) => e.title === "Aftermath");
  check("dragging a milestone in edit mode moves it (Aftermath now earlier: " + a2.at + ")", a2.at === 2, JSON.stringify(a2.at));
  const hid = (await events()).find((e) => e.title === "Heist"); const hn = page.locator('.cx-tl-ev[data-id="' + hid.id + '"]'); await hn.scrollIntoViewIfNeeded(); const hb = await hn.boundingBox();
  await page.mouse.move(hb.x + hb.width - 4, hb.y + hb.height / 2); await page.mouse.down(); await page.mouse.move(hb.x + hb.width - 4 + 190, hb.y + hb.height / 2, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(500);
  const h2 = (await events()).find((e) => e.title === "Heist"); check("dragging the right edge turns a milestone into a range", h2.to != null && h2.to > h2.at, JSON.stringify([h2.at, h2.to]));
  const bl = (await events()).find((e) => e.title === "Blackout"); const bn = page.locator('.cx-tl-ev[data-id="' + bl.id + '"]'); await bn.scrollIntoViewIfNeeded(); const bb = await bn.boundingBox();
  await page.mouse.move(bb.x + bb.width - 4, bb.y + bb.height / 2); await page.mouse.down(); await page.mouse.move(bb.x + bb.width - 4 - 190, bb.y + bb.height / 2, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(500);
  const b2 = (await events()).find((e) => e.title === "Blackout"); check("dragging the right edge back shortens a range", b2.to < bl.to, JSON.stringify([bl.to, b2.to]));
  await page.locator(".cx-tl-range").nth(1).scrollIntoViewIfNeeded(); const r1 = await page.locator(".cx-tl-range").nth(1).boundingBox(); const before = (await data()).timelines.find((t) => t.id === "campaign").ranges[1];
  await page.mouse.move(r1.x + 4, r1.y + r1.height / 2); await page.mouse.down(); await page.mouse.move(r1.x + 4 - 190, r1.y + r1.height / 2, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(500);
  const after = (await data()).timelines.find((t) => t.id === "campaign").ranges[1]; check("a range can be stretched at its start in edit mode, too", after.from < before.from, JSON.stringify([before, after]));
  const lanePre = (await events()).find((e) => e.title === "Arrival").track;
  check("clicking (without dragging) in edit mode still opens the editor", await (async () => { await page.click(".cx-tl-ev >> nth=0"); const ok = !!(await page.waitForSelector(".cx-ev", { timeout: 1500 }).catch(() => null)); await page.keyboard.press("Escape"); await page.waitForTimeout(150); return ok; })());
  await page.click('[data-a="edit"]');
  // --- players: colour band per player, strong kind backgrounds
  await page.click('[data-a="players"]'); await page.waitForSelector(".cx-modal"); await page.click('.cx-modal [data-a="add"]'); await page.keyboard.type("Aria"); await page.click('.cx-modal [data-a="add"]'); await page.keyboard.type("Brom"); await page.click('.cx-modal button[type="submit"]'); await page.waitForTimeout(500);
  const pl = (await data()).players; check("players are saved with their own colours", pl.length === 2 && pl[0].name === "Aria" && pl[0].color !== pl[1].color, JSON.stringify(pl));
  await page.locator(".cx-tl-ev", { hasText: "Heist" }).first().scrollIntoViewIfNeeded(); await page.locator(".cx-tl-ev", { hasText: "Heist" }).first().click(); await page.waitForSelector(".cx-ev");
  check("the player chips show for player-related events", (await page.$$(".cx-ev-pchips [data-p]")).length === 2);
  await page.click('.cx-ev-pchips [data-p]:nth-child(1)'); await page.click('.cx-ev-pchips [data-p]:nth-child(2)'); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(500);
  const heist = (await events()).find((e) => e.title === "Heist"); check("the event stores its players", heist.players.length === 2, JSON.stringify(heist.players));
  check("each player gets a colour band on both sides of the card", (await page.$$eval('.cx-tl-ev[data-id="' + heist.id + '"] .cx-bands-l .cx-band', (n) => n.length)) === 2 && (await page.$$eval('.cx-tl-ev[data-id="' + heist.id + '"] .cx-bands-r .cx-band', (n) => n.length)) === 2);
  const bgOf = (sel) => page.$eval(sel, (n) => getComputedStyle(n).backgroundColor + getComputedStyle(n).backgroundImage);
  const heistBg = await bgOf('.cx-tl-ev[data-id="' + heist.id + '"]'); const whisp = (await events()).find((e) => e.title === "Whispers of a guild"); const whispBg = await bgOf('.cx-tl-ev[data-id="' + whisp.id + '"]'); const norm = (await events()).find((e) => e.title === "Aftermath");
  const normBg = await bgOf('.cx-tl-ev[data-id="' + norm.id + '"]'); check("player-related, rumor and normal cards have different backgrounds", heistBg !== normBg && whispBg !== normBg && heistBg !== whispBg, [heistBg, whispBg, normBg].join(" | "));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "timeline-players.png") });
  // --- new timeline: three buttons
  await page.click("[data-new]"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Guild wars"); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-choice-actions");
  const labels = await page.$$eval(".cx-choice-actions .cx-btn", (n) => n.map((x) => x.textContent)); check("the new-timeline dialog offers Years / Milestones / Cancel", labels.join("|") === "Years|Milestones|Cancel", labels.join("|"));
  await page.click('.cx-choice-actions .cx-btn:has-text("Years")'); await page.waitForTimeout(500);
  const gw = (await data()).timelines.find((t) => t.name === "Guild wars"); check("'Years' creates a to-scale timeline and selects it", gw && gw.scale === "linear" && (await page.textContent(".cx-tlv-tab.is-on")).includes("Guild wars"), JSON.stringify(gw));
  await page.click("[data-new]"); await page.fill(".cx-modal input", "Cancel me"); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-choice-actions"); await page.click('.cx-choice-actions .cx-btn:has-text("Cancel")'); await page.waitForTimeout(300);
  check("Cancel creates nothing", !(await data()).timelines.some((t) => t.name === "Cancel me"));
  await page.click("[data-new]"); await page.fill(".cx-modal input", "Acts"); await page.keyboard.press("Enter"); await page.click('.cx-choice-actions .cx-btn:has-text("Milestones")'); await page.waitForTimeout(500);
  check("'Milestones' creates an ordered timeline", (await data()).timelines.find((t) => t.name === "Acts").scale === "ordinal");
  // --- delete any timeline (also the examples)
  page.on("dialog", () => {});
  await page.click('[data-a="settings"]'); await page.waitForSelector(".cx-tr-row"); await page.click('.cx-modal [data-act="delete"]'); await page.waitForSelector(".cx-modal [data-act=ok]"); await page.click(".cx-modal [data-act=ok]"); await page.waitForTimeout(500);
  check("a timeline can be deleted from its settings", !(await data()).timelines.some((t) => t.name === "Acts"));
  await page.click("[data-tl=history]"); await page.click("[data-tl=history]", { button: "right" }); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Delete timeline" }).click(); await page.waitForSelector(".cx-modal [data-act=ok]"); await page.click(".cx-modal [data-act=ok]"); await page.waitForTimeout(500);
  check("even the example 'Universe history' can be deleted (right-click the tab)", !(await data()).timelines.some((t) => t.id === "history"));
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} timeline2 check(s) FAILED` : "\nall timeline2 checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
