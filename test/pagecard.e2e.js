/** Page cards: an NPC (existing or new) shown inside a location page – name / summary / full, edits go to the real page. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping pagecard test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-pagecard-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 950 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message)); page.on("dialog", (d) => d.dismiss());
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", ...(t ? { content: [{ type: "text", text: t }] } : {}) });
  const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const open = async (id) => { await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500); };
  const focusEnd = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel + " .ProseMirror").editor; e.commands.focus("end"); }, sel);
  const HD = await mk({ title: "Hafen Dura", type: "city" });
  const MARA = await mk({ title: "Mara Voss", type: "npc", doc: { type: "doc", content: [sec("summary", "Summary", P("Hafenmeisterin von Dura.")), sec("history", "History", P("Floh einst vor dem Krieg."))] } });
  const BRAN = await mk({ title: "Bran", type: "npc", doc: { type: "doc", content: [P("Ein stiller Fischer."), P("Kennt jeden Pier.")] } });
  await page.evaluate(() => window.cx.reloadPages()); await open(HD);

  // --- insert an existing page as a card
  await page.evaluate(() => { const e = window.codexApp.view.editor; e.commands.focus("end"); }); await page.waitForTimeout(300);
  await page.keyboard.type("/page card"); await page.waitForTimeout(400); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-picker input"); await page.keyboard.type("Mara"); await page.waitForTimeout(250); await page.keyboard.press("Enter");
  await page.waitForSelector(".cx-pcard .cx-pc-body .ProseMirror"); await page.waitForTimeout(400);
  check("the card shows icon, name and type of the page", (await page.inputValue(".cx-pc-title")) === "Mara Voss" && (await page.textContent(".cx-pc-type")) === "NPC", await page.inputValue(".cx-pc-title"));
  const sum = await page.textContent(".cx-pc-body"); check("summary mode shows only the short text (the Summary section)", sum.includes("Hafenmeisterin") && !sum.includes("Floh einst"), sum);
  check("the summary is read-only", (await page.getAttribute(".cx-pc-body .ProseMirror", "contenteditable")) === "false", "");
  check("the host page only holds a reference (id, title, mode)", await page.evaluate((id) => { const o = []; window.codexApp.view.editor.state.doc.descendants((n) => { if (n.type.name === "pageCard") o.push(n.attrs); }); return o.length === 1 && o[0].id === id && o[0].mode === "summary" && !JSON.stringify(o).includes("Hafenmeisterin"); }, MARA), "");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "pcard-summary.png") });

  // --- fold states
  await page.click('.cx-pc-modes [data-m="name"]'); await page.waitForTimeout(300);
  check("Name shows the header only", await page.$eval(".cx-pc-body", (n) => n.hidden) === true && (await page.evaluate(() => window.codexApp.view.editor.state.doc.lastChild.type.name)) !== undefined, "");
  await page.click(".cx-pc-fold"); await page.waitForTimeout(400); check("the arrow unfolds to the mode it had before", (await page.getAttribute(".cx-pcard", "data-mode")) === "summary" && (await page.$eval(".cx-pc-body", (n) => n.hidden)) === false, await page.getAttribute(".cx-pcard", "data-mode"));
  await page.click('.cx-pc-modes [data-m="full"]'); await page.waitForTimeout(600);
  const full = await page.textContent(".cx-pc-body"); check("Full shows the whole page, editable", full.includes("Hafenmeisterin") && full.includes("Floh einst") && (await page.getAttribute(".cx-pc-body .ProseMirror", "contenteditable")) === "true", full);
  check("the card remembers its mode in the host page", await page.evaluate(() => { let m; window.codexApp.view.editor.state.doc.descendants((n) => { if (n.type.name === "pageCard") m = n.attrs.mode; }); return m; }) === "full", "");

  // --- editing inside the card edits the real page
  await focusEnd(".cx-pc-body"); await page.keyboard.press("Enter"); await page.keyboard.type("Neuer Absatz aus der Karte."); await page.waitForTimeout(1600);
  const real = await get(MARA); check("typing in the card saves into the real page", JSON.stringify(real.doc).includes("Neuer Absatz aus der Karte.") && real.title === "Mara Voss" && real.type === "npc", JSON.stringify(real.doc).slice(0, 200));
  check("the host page was not changed by it", !JSON.stringify(await get(HD)).includes("Neuer Absatz"), "");
  const bl = await page.evaluate(async (id) => (await (await fetch("/api/backlinks/" + id)).json()).map((x) => x.id), MARA); check("the host page counts as a backlink of the card's page", bl.includes(HD), JSON.stringify(bl));

  // --- the same page open in the side peek follows the card (and the other way round)
  await page.evaluate((id) => window.codexApp.openPage(id, { peek: true }), MARA); await page.waitForSelector("#peek .cx-prose"); await page.waitForTimeout(700);
  check("a peek of the page shows what the card saved", (await page.textContent("#peek .cx-prose")).includes("Neuer Absatz aus der Karte."), "");
  await focusEnd(".cx-pc-body"); await page.keyboard.type(" Zweiter Satz."); await page.waitForTimeout(1800);
  check("and follows later edits made in the card", (await page.textContent("#peek .cx-prose")).includes("Zweiter Satz."), await page.textContent("#peek .cx-prose"));
  await focusEnd("#peek"); await page.keyboard.press("Enter"); await page.keyboard.type("Aus dem Peek."); await page.waitForTimeout(1800);
  check("edits made in the page itself show up in the card", (await page.textContent(".cx-pcard .cx-pc-body")).includes("Aus dem Peek."), (await page.textContent(".cx-pcard .cx-pc-body")).slice(-80));
  const real2 = await get(MARA); check("nothing was lost on either side", JSON.stringify(real2.doc).includes("Zweiter Satz.") && JSON.stringify(real2.doc).includes("Aus dem Peek."), JSON.stringify(real2.doc).slice(-200));
  await page.click("#peek-close"); await page.waitForTimeout(300);

  // --- rename from the card
  await page.fill(".cx-pc-title", "Mara Voss-Hale"); await page.keyboard.press("Enter"); await page.waitForTimeout(800);
  check("renaming in the card renames the page", (await get(MARA)).title === "Mara Voss-Hale" && (await page.evaluate((id) => window.cx.pageTitle(id), MARA)) === "Mara Voss-Hale", (await get(MARA)).title);
  check("and keeps its text", JSON.stringify(await get(MARA)).includes("Zweiter Satz."), "");

  // --- a new NPC written straight into the location page
  await page.evaluate(() => { const e = window.codexApp.view.editor; e.commands.focus("end"); e.commands.insertContent({ type: "paragraph" }); }); await page.waitForTimeout(300);
  await page.keyboard.type("/npc card"); await page.waitForTimeout(400); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Tilda Ash"); await page.keyboard.press("Enter"); await page.waitForTimeout(900);
  const tilda = await page.evaluate(() => [...window.cx.pages.values()].find((p) => p.title === "Tilda Ash"));
  check("a new NPC page was created", tilda && tilda.type === "npc", JSON.stringify(tilda));
  const tp = tilda && await get(tilda.id); check("with this location set (Location relation)", tp && tp.relations.some((r) => r.name === "Location" && r.id === HD), JSON.stringify(tp && tp.relations));
  check("and its card opens in Full mode, ready to write", (await page.$$eval('.cx-pcard[data-mode="full"]', (n) => n.length)) === 2, "");
  await page.locator('.cx-pcard', { has: page.locator('input.cx-pc-title[value="Tilda Ash"], .cx-pc-title') }).last().locator(".cx-pc-body .ProseMirror").click(); await page.keyboard.type("Schmugglerin mit Charme."); await page.waitForTimeout(1600);
  check("what is typed into the new card lands in the new page", JSON.stringify((await get(tilda.id)).doc).includes("Schmugglerin"), JSON.stringify((await get(tilda.id)).doc).slice(0, 200));
  const res = await page.evaluate(async (id) => (await (await fetch("/api/present/" + id)).json()).map((x) => x.title), HD); check("she appears among the residents of the location (Atlas)", res.includes("Tilda Ash"), JSON.stringify(res));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "pcard-full.png"), fullPage: false });

  // --- a card inside a card, a card of the page itself, a card of a deleted page
  const GHOST = "00000000-0000-4000-8000-000000000000";
  await fetch(`http://127.0.0.1:${port}/api/page/${MARA}?token=t`).catch(() => {});
  const marap = await get(MARA); marap.doc.content.push({ type: "pageCard", attrs: { id: BRAN, title: "Bran", mode: "full" } });
  await page.evaluate(async ([id, pg]) => { await fetch("/api/page/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); }, [MARA, marap]);
  const hp = await get(HD); hp.doc.content.push({ type: "pageCard", attrs: { id: HD, title: "me", mode: "summary" } }, { type: "pageCard", attrs: { id: GHOST, title: "Gone", mode: "summary" } });
  await page.evaluate(async ([id, pg]) => { await fetch("/api/page/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); }, [HD, hp]);
  await open(MARA); await page.waitForTimeout(300); await open(HD); await page.waitForSelector(".cx-pcard"); await page.waitForTimeout(500);
  const notes = await page.$$eval(".cx-pc-note", (n) => n.map((x) => x.textContent.trim()));
  check("a card of the page it is on says so instead of recursing", notes.some((x) => x.includes("shows the page it is on")), JSON.stringify(notes));
  check("a card of a deleted page says so and offers to remove it", notes.some((x) => x.includes("no longer exists")), JSON.stringify(notes));
  const mara = page.locator(".cx-pcard").filter({ has: page.locator('.cx-pc-title') }).first(); await page.waitForTimeout(200);
  const nestedTxt = await page.$$eval(".cx-pcard .cx-pcard .cx-pc-body", (n) => n.map((x) => x.textContent.trim()));
  check("a card inside a card shows its page too (cards nest, a page never contains itself)", nestedTxt.length === 1 && nestedTxt[0].includes("Ein stiller Fischer"), JSON.stringify(nestedTxt));

  // --- removing a card keeps the page
  await page.locator('.cx-pcard >> nth=0').locator('[data-a="more"]').first().click(); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Remove the card" }).click(); await page.waitForTimeout(500);
  check("removing a card keeps the page and offers Undo", (await get(MARA)).title === "Mara Voss-Hale" && (await page.textContent(".cx-toast, .cx-toasts")).includes("page itself is kept"), "");
  check("search finds a page by the name on a card", await page.evaluate(async () => (await (await fetch("/api/search?q=Tilda")).json()).some((r) => r.title === "Hafen Dura")), "");
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} pagecard check(s) FAILED` : "\nall pagecard checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
