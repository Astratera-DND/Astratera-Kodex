/** Culture lore end to end: mark text in a Culture section, see it on the Lore page, "Open in page", Alt+A → Culture reference, hover preview, click → Lore page. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-lore2-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const open = async (id) => { await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500); };
  const RITE = "Die Toten werden dem Wind übergeben. Niemand trauert länger als drei Tage.";
  const folk = await mk({ title: "Die Aurelier", type: "folk", doc: { type: "doc", content: [sec("culture", "Culture", P(RITE), P("Sie lieben Musik.")), sec("history", "History", P("Vor 40 Jahren kam der Wind."))] } });
  const planet = await mk({ title: "Helion", type: "planet", doc: { type: "doc", content: [sec("culture", "Culture", P("Auf Helion wird nie geschlafen."))] } });
  const npc = await mk({ title: "Ira", type: "npc", doc: { type: "doc", content: [P("Ira sagt: ")] } });
  await open(folk);
  const menu = async (para) => page.evaluate((para) => { const ed = window.codexApp.view.editor; let from = 0, to = 0; ed.state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent.startsWith(para)) { from = pos + 1; to = pos + 1 + n.content.size; } }); ed.commands.setTextSelection({ from, to }); const r = ed.view.coordsAtPos(from); const el = ed.view.domAtPos(from).node; (el.nodeType === 3 ? el.parentElement : el).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 })); }, para);
  await menu("Vor 40"); await page.waitForSelector(".cx-menu-item"); let labels = await page.$$eval(".cx-menu-title", (e) => e.map((x) => x.textContent)); check("History section: no culture item", !labels.some((l) => /Culture Lore/.test(l)), labels.join("|"));
  await page.keyboard.press("Escape");
  await menu("Die Toten"); await page.waitForSelector(".cx-menu-item"); labels = await page.$$eval(".cx-menu-title", (e) => e.map((x) => x.textContent));
  check("Culture section: 'Mark as Culture Lore…' is offered", labels.some((l) => /Mark as Culture Lore/.test(l)), labels.join("|"));
  await page.click(".cx-menu-item:has-text('Mark as Culture Lore')"); await page.waitForSelector(".cx-lore-dlg");
  check("the dialog shows the text as it will look", /Die Toten werden dem Wind/.test(await page.textContent(".cx-lore-dlg .cx-lore-prev")), "");
  await page.fill('.cx-lore-dlg [name=title]', "Wind burial"); await page.click(".cx-lore-dlg button[type=submit]"); await page.waitForTimeout(600);
  const entries = await page.evaluate(() => window.cx.lore.entries); check("an entry was stored with title, text and source page", entries.length === 1 && entries[0].title === "Wind burial" && entries[0].page === folk && /Wind/.test(entries[0].text), JSON.stringify(entries));
  const id = entries[0].id;
  // the Lore page
  await page.evaluate(() => window.codexApp.openPage("lore")); await page.waitForSelector(".cx-lore-page.is-folded"); check("page groups are folded at first", (await page.$$(".cx-lore-card")).length === 0, ""); await page.click("[data-foldall]"); await page.waitForSelector(".cx-lore-card"); await page.waitForTimeout(400);
  const cards = await page.$$eval(".cx-lore-card", (c) => c.map((x) => x.querySelector("h3").textContent + (x.classList.contains("is-section") ? " [section]" : " [marked]")));
  check("marked entry and both Culture sections are listed", cards.length === 3 && cards.includes("Wind burial [marked]") && cards.filter((c) => /section/.test(c)).length === 2, cards.join("|"));
  const heads = await page.$$eval(".cx-lore-ch", (h) => h.map((x) => x.textContent.replace(/\s+/g, " ").trim())); check("grouped by folk / places", /Folks/.test(heads[0]) && /Worlds/.test(heads[1]), heads.join("|"));
  await page.fill(".cx-lore-q", "wind"); await page.waitForTimeout(200); check("search narrows the list", (await page.$$(".cx-lore-card")).length === 2, String((await page.$$(".cx-lore-card")).length));
  await page.fill(".cx-lore-q", "schlafen"); await page.waitForTimeout(200); check("search finds text of a section on another page", (await page.$$(".cx-lore-card")).length === 1, ""); await page.fill(".cx-lore-q", "");
  await page.click('[data-cat="place"]'); await page.waitForTimeout(200); check("category chip filters", (await page.$$(".cx-lore-card")).length === 1, ""); await page.click('[data-cat="all"]');
  await page.click('[data-group="page"]'); await page.waitForTimeout(200); check("group by page", (await page.$$(".cx-lore-ph")).length === 2, String((await page.$$(".cx-lore-ph")).length));
  await page.click('[data-kind="entry"]'); await page.waitForTimeout(200); check("only marked lore", (await page.$$(".cx-lore-card")).length === 1, "");
  await page.evaluate(() => window.codexApp.openPage("home")); await page.waitForTimeout(200);
  // an NPC page: Alt+A → Culture reference
  await open(npc); await page.click(".cx-prose"); await page.keyboard.press("Control+End"); await page.keyboard.press("Alt+a"); await page.waitForSelector(".cx-picker input");
  check("Alt+A offers 'Culture reference…'", /Culture reference/.test(await page.textContent(".cx-picker-list")), await page.textContent(".cx-picker-list"));
  await page.fill(".cx-picker input", "culture ref"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-picker input"); await page.waitForTimeout(500);
  await page.fill(".cx-picker input", "wind"); await page.waitForTimeout(250); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  const ref = await page.$(".cx-prose a.cx-cref"); check("a reference link appears in the text", !!ref && (await ref.textContent()) === "Wind burial", ref ? await ref.textContent() : "none");
  await ref.hover(); await page.waitForSelector(".cx-lore-pop", { timeout: 4000 }); const pop = await page.textContent(".cx-lore-pop");
  check("hover shows the full text", /Wind burial/.test(pop) && /übergeben/.test(pop) && /drei Tage/.test(pop), pop);
  await page.mouse.move(5, 5); await page.waitForTimeout(400); check("the preview goes away", !(await page.$(".cx-lore-pop")), "");
  // rename the lore: the link follows
  await page.evaluate(async (id) => { await window.cx.saveLore(id, { title: "Air burial" }); }, id); await page.waitForTimeout(300);
  check("renaming the lore renames the link", (await page.textContent(".cx-prose a.cx-cref")) === "Air burial", await page.textContent(".cx-prose a.cx-cref"));
  await page.click(".cx-prose a.cx-cref"); await page.waitForSelector(".cx-lore-card.is-hl", { timeout: 4000 });
  check("click opens the Lore page at that entry", (await page.textContent(".cx-lore-card.is-hl h3")) === "Air burial", "");
  await page.click(".cx-lore-card.is-hl [data-a=open]"); await page.waitForTimeout(1200);
  const where = await page.evaluate(() => ({ id: window.codexApp.view.id, sel: (() => { const e = window.codexApp.view.editor; const s = e.state.selection; return e.state.doc.textBetween(s.from, s.to); })() }));
  check("'Open in page' jumps to the text", where.id === folk && /Die Toten/.test(where.sel), JSON.stringify(where));
  // exported text
  const txt = await page.evaluate(async (npc) => { const r = await fetch("/api/page/" + npc); const j = await r.json(); return JSON.stringify(j.doc); }, npc); check("the node is saved in the page", /cultureRef/.test(txt), "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nlore ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
