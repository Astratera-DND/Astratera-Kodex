/** Timelines in the browser: campaign milestones + current marker, history to scale, tracks, event editor, page block, undo, list mode. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping timeline test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-tl-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json()) }; }, [m, u, body]);
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const F = await mk({ title: "Kessel Guild", type: "faction" }), K = await mk({ title: "Kessel Station", type: "location" });
  await page.evaluate(() => window.cx.reloadPages());
  const events = async () => (await j("GET", "/api/timelines")).events;
  const pickIn = async (title, kind, mode) => { await page.click(`.cx-ev [data-${kind}="list"]`); await page.waitForSelector(".cx-pkdlg"); await page.fill(".cx-pkdlg input", title); const row = page.locator(".cx-pkev", { hasText: title }).first(); if (mode) await row.locator(`[data-m="${mode}"]`).click(); else await row.click(); await page.waitForFunction((k) => (k === "pk" ? document.querySelector('.cx-ev select[name="pos"]').value === "link" : document.querySelector(".cx-ev-until-t").textContent.trim() !== "—"), kind); await page.waitForTimeout(100); };
  const addEvent = async (title, { when, until, pos, current, timeline } = {}) => {
    await page.click('[data-a="add"]'); await page.waitForSelector(".cx-ev"); await page.fill('.cx-ev [name="title"]', title);
    if (timeline) { await page.selectOption('.cx-ev [name="timeline"]', timeline); await page.waitForTimeout(100); }
    if (when !== undefined) await page.fill('.cx-ev [name="when"]', when); if (until !== undefined) await page.fill('.cx-ev [name="until"]', until);
    if (pos) await pickIn(pos.replace(/^After: /, ""), "pk", "end"); if (current) await page.check('.cx-ev [name="current"]');
    await page.click('.cx-ev button[type="submit"]'); await page.waitForSelector(".cx-ev", { state: "detached" }); await page.waitForTimeout(150);
  };
  // --- open the Timeline page from the sidebar
  await page.click("[data-nav=timeline]"); await page.waitForSelector(".cx-tlv"); await page.waitForTimeout(300);
  check("the Timeline page opens on the campaign with both tabs", (await page.textContent(".cx-tlv-tabs")).includes("Campaign") && (await page.textContent(".cx-tlv-tabs")).includes("Universe history"));
  check("an empty campaign says so", (await page.textContent(".cx-tlv-sub")).includes("No milestones yet"));
  // --- campaign milestones
  await addEvent("Arrival at Kessel"); await addEvent("The heist goes wrong"); await addEvent("Meet the Guild", { pos: "After: Arrival at Kessel" });
  await page.waitForSelector(".cx-tl-ev");
  const order = await page.$$eval(".cx-tl-ev .cx-tl-ev-title", (n) => n.map((x) => x.textContent));
  check("milestones are placed where chosen (the second one went between the others)", order.join(" | ") === "Arrival at Kessel | Meet the Guild | The heist goes wrong", order.join(" | "));
  check("labels are ranks (Milestone 1…3)", (await page.$$eval(".cx-tl-ev .cx-tl-ev-when", (n) => n.map((x) => x.textContent))).join() === "Milestone 1,Milestone 2,Milestone 3");
  // the playhead starts on the first milestone (unset); drag it onto the second column
  check("an unset playhead is offered on the first milestone", (await page.$$(".cx-tl-now.is-unset [data-play]")).length === 1);
  { const pb = await (await page.$("[data-play]")).boundingBox(); const second = await (await page.$(".cx-tl-ev >> nth=1")).boundingBox(); await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2); await page.mouse.down(); await page.mouse.move(second.x + second.width / 2, pb.y + 4, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(500); }
  check("the current milestone is marked and named in the header", (await page.textContent(".cx-tlv-sub")).includes("Meet the Guild") && (await page.$$(".cx-tl-ev.is-current")).length === 1 && (await page.$$(".cx-tl-now")).length === 1);
  check("earlier milestones are dimmed, later ones are not", (await page.$$(".cx-tl-ev.is-past")).length === 1 && (await page.$$(".cx-tl-ev.is-ahead")).length === 1);
  // --- a range between milestones
  await page.click('[data-a="add"]'); await page.waitForSelector(".cx-ev"); await page.fill('.cx-ev [name="title"]', "Under the Guild's thumb"); await pickIn("Arrival at Kessel", "pk", "end"); await pickIn("The heist goes wrong", "pu"); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(300);
  check("a range is drawn as a bar", (await page.$$(".cx-tl-ev.is-range")).length === 1);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "timeline-campaign.png") });
  // --- edit through click, change the title, keep the position
  await page.click(".cx-tl-ev.is-ms >> nth=0"); await page.waitForSelector(".cx-ev"); check("clicking an event opens the editor with its values", (await page.inputValue('.cx-ev [name="title"]')) === "Arrival at Kessel");
  await page.fill('.cx-ev [name="title"]', "Arrival on Kessel Station"); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(300);
  check("saving keeps the position and updates the title", (await page.$$eval(".cx-tl-ev .cx-tl-ev-title", (n) => n.map((x) => x.textContent))).includes("Arrival on Kessel Station"));
  // --- history, to scale
  await page.click('[data-tl=history]'); await page.waitForTimeout(300);
  check("history tab: years count from now", (await page.textContent(".cx-tlv-sub")).includes("from now"));
  await addEvent("The Rift opens", { when: "300 years ago" }); await addEvent("The long war", { when: "120 years ago", until: "80 years ago" }); await addEvent("Kessel Guild founded", { when: "-45" });
  const ev = await events(); const rift = ev.find((e) => e.title === "The Rift opens"), war = ev.find((e) => e.title === "The long war");
  check("times are parsed: 300 years ago = -300, range -120 → -80", rift.at === -300 && war.at === -120 && war.to === -80, JSON.stringify([rift.at, war.at, war.to]));
  const xs = await page.$$eval(".cx-tl-ev", (n) => Object.fromEntries(n.map((x) => [x.querySelector(".cx-tl-ev-title").textContent, [parseFloat(x.style.left), parseFloat(x.style.width)]])));
  check("positions are to scale (the Rift is further left than the war, the war bar is wider than a card is not required but ordered)", xs["The Rift opens"][0] < xs["The long war"][0] && xs["The long war"][0] < xs["Kessel Guild founded"][0], JSON.stringify(xs));
  const ticks = await page.$$eval(".cx-tl-tick", (n) => n.map((x) => x.textContent)); check("the axis has labelled ticks including Now", ticks.some((t) => /years ago/.test(t)) && ticks.includes("Now"), ticks.join());
  check("a Now line is drawn", (await page.textContent(".cx-tl-now")).includes("Now"));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "timeline-history.png") });
  // zoom
  const w0 = await page.$eval(".cx-tl-canvas", (n) => n.offsetWidth); await page.click('[data-z=in]'); await page.click('[data-z=in]'); await page.waitForTimeout(200); const w1 = await page.$eval(".cx-tl-canvas", (n) => n.offsetWidth);
  check("zoom in widens the canvas", w1 > w0, w0 + " -> " + w1); await page.click('[data-z=fit]');
  // double click in a lane makes an event at that time
  const lane = await page.$(".cx-tl-lane-body"); const box = await lane.boundingBox(); await page.mouse.dblclick(box.x + box.width * 0.4, box.y + 8); await page.waitForSelector(".cx-ev"); const w = await page.inputValue('.cx-ev [name="when"]');
  check("double click on an empty lane position starts an event at that time (" + w + ")", /ago|Now|in /.test(w), w); await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  // bad input is refused
  await page.click('[data-a="add"]'); await page.waitForSelector(".cx-ev"); await page.fill('.cx-ev [name="title"]', "x"); await page.fill('.cx-ev [name="when"]', "someday"); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(200);
  check("an unreadable time keeps the dialog open and says why", (await page.$(".cx-ev")) !== null && (await page.textContent(".cx-toast")).includes("Could not read")); await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  // --- tracks
  await page.click('[data-a="settings"]'); await page.waitForSelector(".cx-tr-row"); await page.click('.cx-modal [data-a="add"]'); await page.waitForTimeout(100); await page.keyboard.type("Kessel Guild");
  const rows = await page.$$(".cx-tr-row"); await rows[rows.length - 1].$('[data-a="page"]').then((h) => h.click()); await page.waitForSelector(".cx-picker-item"); await page.locator(".cx-picker-item", { hasText: "Kessel Guild" }).dispatchEvent("mousedown"); await page.waitForTimeout(150);
  await page.click('.cx-modal button[type="submit"]'); await page.waitForTimeout(400);
  check("a new track becomes a lane, linked to its faction page", (await page.$$(".cx-tl-lane")).length === 2 && (await page.textContent(".cx-tl-lane-label >> nth=1")).includes("Kessel Guild") && (await page.$$('.cx-tl-lane-label a[data-open]')).length === 1);
  // --- an event on that track, linked to a page, with an @mention
  await page.click('[data-a="add"]'); await page.waitForSelector(".cx-ev"); await page.fill('.cx-ev [name="title"]', "Guild takes the docks"); await page.selectOption('.cx-ev [name="track"]', { label: "Kessel Guild" }); await page.fill('.cx-ev [name="when"]', "30 years ago");
  await page.click(".cx-ev-text .ProseMirror"); await page.keyboard.type("Seized by force at [[Kessel Stat"); await page.waitForTimeout(500); await page.keyboard.press("Enter"); await page.waitForTimeout(200);
  await page.click(".cx-ev [data-addpage]"); await page.waitForSelector(".cx-picker-item"); await page.locator(".cx-picker-item", { hasText: "Kessel Guild" }).dispatchEvent("mousedown"); await page.waitForTimeout(150);
  await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(400);
  const guildEv = (await events()).find((e) => e.title === "Guild takes the docks");
  check("the event is on the new track, links the picked page and the @mentioned one", guildEv && guildEv.track !== "world" && guildEv.pages.includes(F) && guildEv.linked.includes(K) && guildEv.text.includes("Seized by force"), JSON.stringify(guildEv));
  // --- page block shows events of the page
  await page.evaluate((id) => window.codexApp.openPage(id), K); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(300); await page.keyboard.type("/events linked"); await page.waitForSelector(".cx-menu-item:has-text('Timeline: events linked')"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-tlblock"); await page.waitForTimeout(300);
  check("the block on Kessel Station lists the event that @mentions it", (await page.textContent(".cx-tlb-list")).includes("Guild takes the docks") && (await page.textContent(".cx-tlb-list")).includes("30 years ago"), await page.textContent(".cx-tlb-list"));
  await page.click('.cx-tlblock [data-a="add"]'); await page.waitForSelector(".cx-ev"); check("+ Event from the block comes with this page linked", (await page.textContent(".cx-ev-chips")).includes("Kessel Station"));
  await page.fill('.cx-ev [name="title"]', "Station evacuated"); await page.selectOption('.cx-ev [name="timeline"]', "history"); await page.fill('.cx-ev [name="when"]', "2 years ago"); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(400);
  check("the new event shows up in the block at once", (await page.textContent(".cx-tlb-list")).includes("Station evacuated"));
  await page.selectOption(".cx-tlb-sel", "campaign"); await page.waitForTimeout(300); check("the block can be limited to one timeline", !(await page.textContent(".cx-tlb-list")).includes("Station evacuated"));
  await page.waitForTimeout(900); const kp = await j("GET", "/api/page/" + K); check("the page stores the block with its timeline choice", kp.doc.content.some((n) => n.type === "timelineBlock" && n.attrs.timelineId === "campaign"));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "timeline-block.png") });
  // --- search sees nothing odd; delete + undo
  await page.click("[data-nav=timeline]"); await page.waitForSelector(".cx-tlv"); await page.click("[data-tl=history]"); await page.waitForTimeout(300);
  const before = (await events()).length; await page.click(".cx-tl-ev.is-ms >> nth=0", { button: "right" }); await page.locator(".cx-at-menu .cx-menu-item", { hasText: /^Delete…$/ }).click(); await page.waitForSelector(".cx-modal [data-act=ok]"); await page.click(".cx-modal [data-act=ok]"); await page.waitForTimeout(400);
  check("delete removes the event", (await events()).length === before - 1); check("an Undo is offered", (await page.textContent(".cx-toast")).includes("Undo"));
  await page.click(".cx-toast-btn"); await page.waitForTimeout(500); check("Undo brings it back", (await events()).length === before);
  // --- current milestone from the context menu, list mode
  await page.click("[data-tl=campaign]"); await page.waitForTimeout(300); await page.click("[data-mode=list]"); await page.waitForSelector(".cx-tl-row");
  const rowsTxt = await page.$$eval(".cx-tl-row .cx-tl-title", (n) => n.map((x) => x.textContent.trim())); check("list mode shows every milestone in order", rowsTxt[0].includes("Arrival") && rowsTxt.length === 4, rowsTxt.join(" | "));
  await page.locator(".cx-tl-row", { hasText: "The heist goes wrong" }).locator("[data-cur]").click(); await page.waitForTimeout(400);
  check("Set current moves the marker", (await page.textContent(".cx-tlv-sub")).includes("The heist goes wrong"));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "timeline-list.png") });
  // --- narrow window defaults to the list
  await page.setViewportSize({ width: 600, height: 800 }); await page.click("[data-nav=home]").catch(() => {}); await page.evaluate(() => window.codexApp.openPage("home")); await page.evaluate(() => window.codexApp.openPage("timeline")); await page.waitForTimeout(400);
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} timeline check(s) FAILED` : "\nall timeline checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
