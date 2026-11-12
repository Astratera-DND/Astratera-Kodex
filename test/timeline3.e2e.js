/** Timeline event blocks inside page text: write in place, edit dialog, pick an existing event, sort by time, remove / delete. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping timeline3 test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-tl3-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 950 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json()) }; }, [m, u, body]);
  const events = async () => (await j("GET", "/api/timelines")).events;
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const H = await mk({ title: "History of Kessel", type: "faction" });
  await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage(id), H); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  const slash = async (name) => { await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(300); await page.keyboard.type("/" + name); await page.waitForSelector(".cx-menu-item:has-text('" + name.slice(0, 18) + "')"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForTimeout(500); };

  // --- a new event written in place
  await slash("Timeline event (write");
  await page.waitForSelector(".cx-tle");
  check("the slash menu inserts a block with the title field focused", await page.evaluate(() => document.activeElement && document.activeElement.classList.contains("cx-tle-title")));
  await page.keyboard.type("The Rift opens"); await page.keyboard.press("Enter"); await page.waitForTimeout(200); await page.keyboard.type("The sky tore open over Kessel. Nothing was the same."); await page.waitForTimeout(1200);
  let ev = (await events()).find((e) => e.title === "The Rift opens");
  check("the event is created and linked to this page, title and text saved as you type", ev && ev.pages.includes(H) && ev.text.includes("sky tore open") && ev.timeline, JSON.stringify(ev));
  // --- the same Edit dialog as in the timeline
  await page.click('.cx-tle [data-a="edit"] >> nth=-1'); await page.waitForSelector(".cx-ev");
  check("Edit opens the event dialog with the text", (await page.inputValue('.cx-ev [name="title"]')) === "The Rift opens" && (await page.textContent(".cx-ev-text")).includes("sky tore open"));
  await page.selectOption('.cx-ev [name="timeline"]', "history"); await page.waitForTimeout(100); await page.fill('.cx-ev [name="when"]', "300 years ago"); await page.click('.cx-ev .cx-kind[data-k="rumor"]'); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(500);
  check("the block shows the time and type after editing", (await page.textContent(".cx-tle .cx-tle-when")).includes("300 years ago") && (await page.textContent(".cx-tle .cx-tle-kinds")).includes("🗣"));
  const bx = await page.evaluate(() => { const t = document.querySelector(".cx-tle .cx-tle-title").getBoundingClientRect().left, w = document.querySelector(".cx-tle .cx-tle-when").getBoundingClientRect().left; return [w, t]; });
  check("the time chip sits left of the title", bx[0] < bx[1], JSON.stringify(bx));
  // --- a second event, defaults follow the first (same timeline), set an earlier time
  await slash("Timeline event (write"); await page.waitForTimeout(300); await page.keyboard.type("Before the Rift"); await page.keyboard.press("Enter"); await page.waitForTimeout(300); await page.keyboard.type("Quiet years."); await page.waitForTimeout(1200);
  const second = (await events()).find((e) => e.title === "Before the Rift"); check("a new block continues on the timeline of the last one", second && second.timeline === "history" && second.pages.includes(H), JSON.stringify(second));
  await page.locator('.cx-tle[data-id="' + second.id + '"] [data-a="edit"]').first().click(); await page.waitForSelector(".cx-ev"); await page.fill('.cx-ev [name="when"]', "500 years ago"); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(500);
  // --- pick an existing event from the timeline
  const old = await j("POST", "/api/events", { timeline: "history", track: "world", title: "The First War", at: -1000, text: "Fought over water." }); await page.evaluate(() => window.cx.refreshTimelines());
  await slash("Timeline event from a"); await page.waitForSelector(".cx-picker"); await page.fill(".cx-picker input", "first"); await page.waitForTimeout(200); await page.keyboard.press("Enter"); await page.waitForTimeout(700);
  check("an existing event can be added as a block (and gets linked to the page)", (await page.$$(".cx-tle")).length === 3 && (await events()).find((e) => e.id === old.id).pages.includes(H));
  const order0 = await page.$$eval(".cx-tle .cx-tle-title", (n) => n.map((x) => x.value)); check("blocks stay in the order they were written", order0.join("|") === "The Rift opens|Before the Rift|The First War", order0.join("|"));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "timeline-event-blocks.png") });
  // --- sort by time
  await slash("Sort timeline events"); await page.waitForTimeout(400);
  const order1 = await page.$$eval(".cx-tle .cx-tle-title", (n) => n.map((x) => x.value)); check("Sort timeline events by time reorders the blocks (oldest first)", order1.join("|") === "The First War|Before the Rift|The Rift opens", order1.join("|"));
  await page.waitForTimeout(1200); const saved = await j("GET", "/api/page/" + H); check("the sorted order is saved in the page", saved.doc.content.filter((n) => n.type === "timelineEvent").map((n) => n.attrs.eventId).join() === [old.id, second.id, ev.id].join(), JSON.stringify(saved.doc.content.map((n) => n.type)));
  // --- time change in the dialog + sort again moves it
  await page.locator('.cx-tle[data-id="' + old.id + '"] [data-a="edit"]').first().click(); await page.waitForSelector(".cx-ev"); await page.fill('.cx-ev [name="when"]', "10 years ago"); await page.click('.cx-ev button[type="submit"]'); await page.waitForTimeout(500);
  await page.locator('.cx-tle[data-id="' + old.id + '"] .cx-tle-body .ProseMirror').click(); await slash("Sort timeline events"); await page.waitForTimeout(400);
  check("after changing a time, sorting moves the block", (await page.$$eval(".cx-tle .cx-tle-title", (n) => n.map((x) => x.value))).join("|") === "Before the Rift|The Rift opens|The First War");
  // --- the timeline shows them
  check("all three events are on the history timeline", ["The Rift opens", "Before the Rift", "The First War"].every((t) => (async () => true)()) && (await events()).filter((e) => e.timeline === "history").length === 3);
  // --- remove the block keeps the event; deleting the event leaves a clear note
  await page.locator('.cx-tle[data-id="' + old.id + '"] [data-a="more"]').first().click(); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Remove this block" }).click(); await page.waitForTimeout(400);
  check("removing the block keeps the event in the timeline", (await page.$$(".cx-tle")).length === 2 && (await events()).some((e) => e.id === old.id));
  await j("DELETE", "/api/events/" + second.id); await page.evaluate(() => window.cx.refreshTimelines()); await page.waitForTimeout(600);
  check("a block whose event was deleted says so and offers to remove itself", (await page.textContent(".cx-tle.is-missing")).includes("no longer exists") && !!(await page.$(".cx-tle.is-missing [data-a=remove]")));
  await page.click(".cx-tle.is-missing [data-a=remove]"); await page.waitForTimeout(300); check("… and removing it works", (await page.$$(".cx-tle.is-missing")).length === 0);
  // --- search sees the event text
  const sr = await j("GET", "/api/search?q=" + encodeURIComponent("sky tore open")); check("page search finds text written inside event blocks", JSON.stringify(sr).includes(H), JSON.stringify(sr).slice(0, 200));
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} timeline3 check(s) FAILED` : "\nall timeline3 checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
