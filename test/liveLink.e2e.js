/** Live links end to end: a multi-line History entry (time line + bullets) becomes ONE timeline event on the page's track and stays linked; Culture keeps lists / bold / images. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-livee-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t, marks) => ({ type: "paragraph", content: [{ type: "text", text: t, ...(marks ? { marks } : {}) }] });
  const UL = (items) => ({ type: "bulletList", content: items.map((t) => ({ type: "listItem", content: [P(t)] })) });
  const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const folk = await mk({ title: "Die Schmiede", type: "folk", doc: { type: "doc", content: [
    sec("history", "History", P("980-900 Jahre - Druck"), UL(["Zogen sich zurück", "Erklären sich für unabhängig"]), P("Das Universum hört nicht zu"), P("100 Jahre - Ende"), P("Nur was arbeitet, bleibt")),
    sec("culture", "Culture", P("Alles Wichtige wird gesungen.", [{ type: "bold" }]), UL(["Wiegenlieder", "Kriegslieder"]), { type: "image", attrs: { src: "assets/x.png", caption: "Die Halle" } })] } });
  await page.evaluate(async () => { const r = await fetch("/api/timelines"); const d = await r.json(); const tl = d.timelines.find((t) => t.id === "history"); await fetch("/api/timelines/history", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tracks: [...tl.tracks, { id: "schmiede", name: "Die Schmiede", color: "orange" }] }) }); await window.cx.refreshTimelines(); });
  await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, folk); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(600);
  // select from the first block to the last block of the first time entry (paragraph, list, paragraph) – the second time line is not selected
  const select = (a, z) => page.evaluate(({ a, z }) => { const ed = window.codexApp.view.editor; let from = null, to = null; ed.state.doc.descendants((n, pos) => { if (n.isTextblock) { const t = n.textContent; if (from == null && t.startsWith(a)) from = pos + 1; if (t.startsWith(z)) to = pos + 1 + n.content.size; } }); ed.commands.setTextSelection({ from, to }); const r = ed.view.coordsAtPos(from); const el = ed.view.domAtPos(from).node; (el.nodeType === 3 ? el.parentElement : el).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 })); }, { a, z });
  await select("980-900", "Das Universum"); await page.waitForSelector(".cx-menu-item"); await page.click(".cx-menu-item:has-text('Add to timeline')"); await page.waitForSelector(".cx-hist");
  check("line mode: one entry", (await page.$$(".cx-hist-row")).length === 1, String((await page.$$(".cx-hist-row")).length));
  const row = await page.$eval(".cx-hist-row", (r) => ({ title: r.querySelector("[data-k=title]").value, mode: r.querySelector(".cx-kind.is-on").dataset.m, at: r.querySelector("[data-k=at]").value, to: (r.querySelector("[data-k=to]") || {}).value, more: (r.querySelector(".cx-hist-q") || {}).textContent }));
  check("title Druck, range 980 → 900 years ago, the other blocks are the text", row.title === "Druck" && row.mode === "range" && row.at === "980 years ago" && row.to === "900 years ago" && /2 more blocks/.test(row.more || ""), JSON.stringify(row));
  check("the track named like the page is chosen automatically", (await page.inputValue("[name=track]")) === "schmiede" && await page.isChecked("[name=where][value=track]"), "");
  check("keep linked is on", await page.isChecked("[name=keep]"), "");
  await page.click(".cx-hist button[type=submit]"); await page.waitForTimeout(900);
  let evs = await page.evaluate(() => window.cx.tl.events.filter((e) => e.origin)); const ev = evs[0];
  check("one event on that track, range, linked", evs.length === 1 && ev.track === "schmiede" && ev.at === -980 && ev.to === -900 && ev.origin.lane === "track" && ev.origin.link && ev.title === "Druck", JSON.stringify(evs));
  check("its text keeps the list", ev.doc && ev.doc.content.some((n) => n.type === "bulletList") && /Das Universum/.test(ev.text) && /Zogen/.test(ev.text), JSON.stringify(ev.doc));
  check("the lines on the page are marked", (await page.$$(".cx-prose .cx-xl.cx-xl-tl")).length === 3 && (await page.$$(".cx-prose .cx-xl-chip")).length === 1, String((await page.$$(".cx-prose .cx-xl.cx-xl-tl")).length));
  check("the second time line is not marked", !/xlink/.test(JSON.stringify((await get(folk)).doc.content[0].content.slice(4))), "");
  // edit the text on the page: the event follows
  await page.evaluate(() => { const ed = window.codexApp.view.editor; let pos = null; ed.state.doc.descendants((n, p) => { if (pos == null && n.isTextblock && n.textContent === "Zogen sich zurück") pos = p + 1 + n.content.size; }); ed.chain().focus().setTextSelection(pos).insertContent(" in die Tiefe").run(); });
  await page.evaluate(() => { const ed = window.codexApp.view.editor; let pos = null; ed.state.doc.descendants((n, p) => { if (pos == null && n.isTextblock && n.textContent.startsWith("980-900")) pos = p + 1; }); ed.chain().focus().setTextSelection({ from: pos, to: pos + 7 }).insertContent("960-900").run(); });
  await page.waitForTimeout(2500);
  const ev2 = await page.evaluate(async () => { await window.cx.refreshTimelines(); return window.cx.tl.events.find((e) => e.origin); });
  check("editing the text on the page updates the event text", /in die Tiefe/.test(ev2.text), ev2.text);
  check("…and the time of the header line", ev2.at === -960 && ev2.to === -900, JSON.stringify([ev2.at, ev2.to]));
  // visible on the timeline without the history filter (it is on a track)
  await page.evaluate(() => { try { localStorage.removeItem("cx.tl.hist"); } catch {} window.codexApp.openPage("timeline:history"); }); await page.waitForSelector(".cx-tl-lane"); await page.waitForTimeout(500);
  check("the event shows on its track while history entries are off", (await page.$$(".cx-tl-lane:not(.is-hist) .cx-tl-ev")).length === 1, String((await page.$$(".cx-tl-ev")).length));
  await page.evaluate((id) => window.codexApp.openPage(id), folk); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(700);
  // unlink via the chip
  await page.click(".cx-xl-chip"); await page.waitForSelector(".cx-menu-item"); await page.click(".cx-menu-item:has-text('Unlink')"); await page.waitForTimeout(600);
  check("unlinking removes the marks", (await page.$$(".cx-prose .cx-xl")).length === 0, "");
  // ---- culture: list, bold, image are kept
  await select("Alles Wichtige", "Kriegslieder"); await page.waitForSelector(".cx-menu-item"); await page.click(".cx-menu-item:has-text('Mark as Culture Lore')"); await page.waitForSelector(".cx-lore-dlg");
  await page.fill(".cx-lore-dlg [name=title]", "Gesang"); await page.click(".cx-lore-dlg button[type=submit]"); await page.waitForTimeout(900);
  const en = await page.evaluate(() => window.cx.lore.entries[0]); const j = JSON.stringify(en.doc);
  check("the lore keeps bold and the list", en.link && /"bold"/.test(j) && /bulletList/.test(j) && /Wiegenlieder/.test(en.text), j);
  check("the image after the marked lines is not part of it (not selected)", !/"image"/.test(j), j);
  await page.evaluate(() => window.codexApp.openPage("lore")); await page.waitForSelector(".cx-lore-page"); await page.click("[data-foldall]"); await page.waitForSelector(".cx-lore-card"); await page.waitForTimeout(900);
  const card = await page.$eval('.cx-lore-card:not(.is-section)', (c) => ({ bold: !!c.querySelector("strong, b"), li: c.querySelectorAll("li").length, live: !!c.querySelector(".cx-lore-live") }));
  check("the Lore page shows the formatted text, marked as live", card.bold && card.li === 2 && card.live, JSON.stringify(card));
  const sectionImg = await page.$$eval(".cx-lore-card.is-section .cx-lore-ed", (h) => h.map((x) => !!x.querySelector("img, .cx-image, [data-type=image]")).join()); check("a whole Culture section shows its image", /true/.test(sectionImg), sectionImg);
  await page.evaluate((id) => window.codexApp.openPage(id), folk); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(600);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; let pos = null; ed.state.doc.descendants((n, p) => { if (pos == null && n.isTextblock && n.textContent === "Wiegenlieder") pos = p + 1 + n.content.size; }); ed.chain().focus().setTextSelection(pos).insertContent(" und Schlaflieder").run(); }); await page.waitForTimeout(2500);
  const en2 = await page.evaluate(async () => { await window.cx.refreshLore(); return window.cx.lore.entries[0]; }); check("editing the page text updates the lore", /Schlaflieder/.test(en2.text), en2.text);
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nlive link ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
