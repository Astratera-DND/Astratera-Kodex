/** Alt+R resolves raw text in one go: names → mentions, quote blocks → Dialog, Alter / Rasse → the NPC fields, "Historie:" → a History section; one undo takes it all back. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-resall-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 800 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  await mk({ title: "Vladi", type: "npc" }); const war = await mk({ title: "Stormborn", type: "folk" });
  const raw = [P("Test text Vladi,"), { type: "blockquote", content: [P("Saying")] }, P("Alter: 130 Jahre,"), P("Rasse:  Stormborn"), P("Historie: "), { type: "bulletList", content: [{ type: "listItem", content: [P("Test")] }] }];
  const npc = await mk({ title: "Test NPC", type: "npc", doc: { type: "doc", content: raw } });
  await page.evaluate(() => window.cx.reloadPages());
  const open = async (id) => { await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500); };
  const docJson = () => page.evaluate(() => window.codexApp.view.editor.getJSON());
  const names = (j) => j.content.map((n) => n.type + (n.attrs && n.attrs.role ? ":" + n.attrs.role : ""));
  await open(npc);
  // select the text (as the DM would: Ctrl+A in the editor) and press Alt+R
  await page.click(".cx-prose"); await page.keyboard.press("Control+a"); await page.keyboard.press("Alt+r"); await page.waitForTimeout(900);
  const j = await docJson(); const flat = JSON.stringify(j);
  check("the name Vladi became a page mention", j.content[0].content.some((n) => n.type === "pageMention" && n.attrs.label === "Vladi"), flat);
  const dlg = j.content.find((n) => n.type === "toggle" && n.attrs.role === "dialog");
  check("the quote block went into a Dialog section", !!dlg && JSON.stringify(dlg).includes("Saying") && !j.content.some((n) => n.type === "blockquote"), flat);
  const his = j.content.find((n) => n.type === "toggle" && n.attrs.role === "history");
  check("\"Historie:\" became a History section holding the list", !!his && JSON.stringify(his).includes("bulletList") && JSON.stringify(his).includes("Test"), flat);
  check("the Alter / Rasse lines left the text", !/Alter:|Rasse:/.test(flat), flat);
  check("Race and Age fields are filled", await page.evaluate((w) => window.codexApp.view.raceId() === w && window.codexApp.view.ageText() === "130", war), await page.evaluate(() => JSON.stringify([window.codexApp.view.page.relations, window.codexApp.view.page.props])));
  check("one toast sums it up", /Resolved:/.test(await page.textContent(".cx-toast, .cx-toasts")) && /age 130/.test(await page.textContent(".cx-toast, .cx-toasts")), await page.textContent(".cx-toast, .cx-toasts"));
  // one undo
  await page.click(".cx-prose"); await page.keyboard.press("Control+z"); await page.waitForTimeout(400);
  const u = await docJson(); check("one Ctrl+Z restores the text (blockquote, Alter, Rasse, no mention)", names(u).join() === "paragraph,blockquote,paragraph,paragraph,paragraph,bulletList" && !JSON.stringify(u).includes("pageMention"), names(u).join() + " " + JSON.stringify(u).slice(0, 200));

  // soft line breaks inside one paragraph, nothing selected (= the whole page)
  const npc2 = await mk({ title: "Second NPC", type: "npc", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Vladi was here" }, { type: "hardBreak" }, { type: "text", text: "Alter: 44" }, { type: "hardBreak" }, { type: "text", text: "Rasse: Stormborn" }, { type: "hardBreak" }, { type: "text", text: "Geheimnisse: sie lügt" }] }] } });
  await page.evaluate(() => window.cx.reloadPages()); await open(npc2);
  await page.click(".cx-prose"); await page.keyboard.press("Control+Home"); await page.keyboard.press("Alt+r"); await page.waitForTimeout(900);
  const j2 = await docJson(); check("with nothing selected the whole page is resolved (line breaks → lines, Geheimnisse → Secrets section)", names(j2).join() === "paragraph,toggle:secrets" && await page.evaluate((w) => window.codexApp.view.raceId() === w && window.codexApp.view.ageText() === "44", war), names(j2).join() + JSON.stringify(j2).slice(0, 300));
  check("…and the toast says it was the whole page", /whole page/.test(await page.textContent(".cx-toast, .cx-toasts")), await page.textContent(".cx-toast, .cx-toasts"));

  // a race that is not in the library is reported, not invented
  const npc3 = await mk({ title: "Third NPC", type: "npc", doc: { type: "doc", content: [P("Rasse: Nobody"), P("Alter: 20")] } });
  await page.evaluate(() => window.cx.reloadPages()); await open(npc3); await page.click(".cx-prose"); await page.keyboard.press("Control+a"); await page.keyboard.press("Alt+r"); await page.waitForSelector(".cx-at-menu");
  check("an unknown race offers to create the Folk page", /Create Folk page “Nobody”/.test(await page.textContent(".cx-at-menu")), await page.textContent(".cx-at-menu"));
  await page.click(".cx-menu-item:has-text('Leave the line as text')"); await page.waitForTimeout(700);
  check("an unknown race stays as text and is reported", /Nobody/.test(await page.textContent(".cx-toast, .cx-toasts")) && JSON.stringify(await docJson()).includes("Rasse: Nobody") && await page.evaluate(() => window.codexApp.view.ageText() === "20"), await page.textContent(".cx-toast, .cx-toasts"));

  // on a non-NPC page the same text just makes sections (no fields)
  const loc = await mk({ title: "Some Place", type: "location", doc: { type: "doc", content: [P("Geschichte: alt."), P("Notizen"), P("viel")] } });
  await page.evaluate(() => window.cx.reloadPages()); await open(loc); await page.click(".cx-prose"); await page.keyboard.press("Control+a"); await page.keyboard.press("Alt+r"); await page.waitForTimeout(700);
  check("on other pages the lines become sections too", names(await docJson()).join() === "toggle:history,toggle:notes", names(await docJson()).join());

  // exported dialog: a quote block on an NPC page travels as a quote
  const QT = require("../src/quotes"); check("a quote block counts as a spoken line for the export", QT.quoteOf({ type: "blockquote", content: [P("Saying")] }) === "Saying", "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nresolve all ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
