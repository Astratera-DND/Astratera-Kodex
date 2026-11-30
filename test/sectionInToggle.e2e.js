/** v0.51: a section added with the cursor inside a plain toggle goes INTO that toggle (cut at the cursor, empty line replaced); a Dialog section on an empty line asks for the speaker at once (Esc = without). */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sit-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const T = (t) => ({ type: "text", text: t }); const P = (...c) => ({ type: "paragraph", content: c.length ? c : [] });
  const TG = (title, ...body) => ({ type: "toggle", attrs: { open: true, level: 0, role: null }, content: [P(T(title)), ...body] });
  const mk = (title, content, extra = {}) => page.evaluate(async ([title, content, extra]) => { const pg = { id: crypto.randomUUID(), kind: "page", title, type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content }, ...extra }; await window.cxApi.createPage(pg); await window.cx.reloadPages(); return pg.id; }, [title, content, extra]);
  const open = async (id) => { await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForFunction((id) => window.codexApp.view && window.codexApp.view.id === id && window.codexApp.view.editor, id); await page.waitForTimeout(700); };
  const caret = (text, off) => page.evaluate(([text, off]) => { const e = window.codexApp.view.editor; let p = -1; e.state.doc.descendants((n, pos) => { if (n.isText && n.text === text) p = pos + off; }); e.commands.focus(); e.commands.setTextSelection(p); }, [text, off]).then(() => page.waitForTimeout(200));
  const emptyCaret = (nth = 0) => page.evaluate((nth) => { const e = window.codexApp.view.editor; const hits = []; e.state.doc.descendants((n, pos) => { if (n.type.name === "paragraph" && n.content.size === 0) hits.push(pos + 1); }); e.commands.focus(); e.commands.setTextSelection(hits[nth]); }, nth).then(() => page.waitForTimeout(200));
  const shape = (n) => n.type === "toggle" ? "§" + ((n.attrs && n.attrs.role) || "t") + "[" + (n.content || []).map(shape).join(",") + "]" : n.type === "paragraph" ? "p:" + (n.content || []).map((c) => c.text || "|").join("") : n.type;
  const outline = () => page.evaluate(() => window.codexApp.view.editor.getJSON().content).then((c) => c.map(shape).join(" / "));
  const addSection = async (name) => { await page.keyboard.press("Alt+a"); await page.waitForSelector(".cx-picker input", { timeout: 4000 }); await page.waitForTimeout(250); await page.keyboard.type(name); await page.waitForTimeout(250); await page.keyboard.press("Enter"); await page.waitForTimeout(500); };
  // ---- inside a toggle
  const A = await mk("In1", [TG("Reise", P(T("eins zwei")), P(T("drei"))), P(T("danach"))]); await open(A); await caret("eins zwei", 4); await addSection("hooks");
  let o = await outline(); check("cursor in the middle of a toggle's text: the section is cut in INSIDE the toggle", o === "§t[p:Reise,p:eins,§hooks[p:Hooks,p],p: zwei,p:drei]" + " / p:danach" || /^§t\[p:Reise,p:eins,§hooks\[[^\]]*\],p: zwei,p:drei\] \/ p:danach$/.test(o), o);
  const B = await mk("In2", [TG("Reise", P(T("eins")), P(T("zwei"))), P(T("danach"))]); await open(B); await caret("zwei", 4); await addSection("hooks");
  o = await outline(); check("cursor at the end of the toggle's last line: the section ends up inside the toggle, after that line", /^§t\[p:Reise,p:eins,p:zwei,§hooks\[[^\]]*\]\] \/ p:danach$/.test(o), o);
  const C = await mk("In3", [TG("Reise", P(T("eins")), P()), P(T("danach"))]); await open(C); await emptyCaret(0); await addSection("hooks");
  o = await outline(); check("an empty line inside a toggle is replaced by the section", /^§t\[p:Reise,p:eins,§hooks\[[^\]]*\]\] \/ p:danach$/.test(o), o);
  const D = await mk("In4", [TG("Aussen", P(T("a")), TG("Innen", P(T("b1")), P(T("b2")))), P(T("danach"))]); await open(D); await caret("b1", 2); await addSection("hooks");
  o = await outline(); check("nested toggles: it goes into the innermost one", /^§t\[p:Aussen,p:a,§t\[p:Innen,p:b,§hooks\[[^\]]*\],p:1,p:b2\]\] \/ p:danach$/.test(o) || /^§t\[p:Aussen,p:a,§t\[p:Innen,p:b1,§hooks\[[^\]]*\],p:b2\]\] \/ p:danach$/.test(o), o);
  const E = await mk("In5", [TG("Reise", P(T("eins"))), P(T("danach"))]); await open(E); await caret("Reise", 3); await addSection("hooks");
  o = await outline(); check("cursor in the toggle's title line: after the toggle, as before", /^§t\[p:Reise,p:eins\] \/ §hooks\[[^\]]*\] \/ p:danach$/.test(o), o);
  const F = await mk("In6", [{ type: "toggle", attrs: { open: true, level: 0, role: "summary" }, content: [P(T("Zusammenfassung")), P(T("body"))] }, P(T("danach"))]); await open(F); await caret("body", 2); await addSection("hooks");
  o = await outline(); check("cursor in a real section: unchanged, the new one follows it", o === "§summary[p:Zusammenfassung,p:body] / §hooks[p:Hooks,p] / p:danach" || /^§summary\[[^\]]*\] \/ §hooks\[[^\]]*\] \/ p:danach$/.test(o), o);
  await caret("body", 2); await page.keyboard.press("Control+z"); await page.waitForTimeout(200);
  const G = await mk("In7", [TG("Reise", P(T("eins zwei"))), P(T("danach"))]); await open(G); await caret("eins zwei", 4); await addSection("hooks"); await page.keyboard.press("Control+z"); await page.waitForTimeout(300);
  o = await outline(); check("one undo takes it away again", o === "§t[p:Reise,p:eins zwei] / p:danach", o);
  // ---- Dialog on an empty line
  const npc = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Vladi", type: "npc", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [] } }; await window.cxApi.createPage(pg); await window.cx.reloadPages(); return pg.id; });
  const H = await mk("Dia1", [P(T("Anfang")), P(), P(T("Ende"))]); await open(H); await emptyCaret(0);
  await page.keyboard.press("Alt+a"); await page.waitForSelector(".cx-picker input"); await page.waitForTimeout(250); await page.keyboard.type("dialog"); await page.waitForTimeout(250); await page.keyboard.press("Enter");
  await page.waitForSelector(".cx-picker input", { timeout: 4000 }); await page.waitForTimeout(250); const title = await page.$eval(".cx-modal-title", (e) => e.textContent); check("Dialog on an empty line opens the NPC picker right away", /speaks/i.test(title), title);
  await page.keyboard.type("Vladi"); await page.waitForTimeout(300); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
  let who = await page.evaluate(() => { const c = window.codexApp.view.editor.getJSON().content; const t = c.find((n) => n.type === "toggle"); return t ? { role: t.attrs.role, who: t.attrs.who, kkey: t.attrs.kkey } : null; });
  check("the chosen NPC is the speaker at once", who && who.role === "dialog" && who.who === npc && /^d_/.test(who.kkey || ""), JSON.stringify(who));
  check("…and the chip shows the name", (await page.$eval(".cx-toggle-who", (e) => e.textContent)).includes("Vladi"), "");
  const I = await mk("Dia2", [P(T("Anfang")), P(), P(T("Ende"))]); await open(I); await emptyCaret(0);
  await page.keyboard.press("Alt+a"); await page.waitForSelector(".cx-picker input"); await page.waitForTimeout(250); await page.keyboard.type("dialog"); await page.waitForTimeout(250); await page.keyboard.press("Enter");
  await page.waitForSelector(".cx-modal-title", { timeout: 4000 }); await page.waitForTimeout(300); await page.keyboard.press("Escape"); await page.waitForTimeout(600);
  who = await page.evaluate(() => { const c = window.codexApp.view.editor.getJSON().content; const t = c.find((n) => n.type === "toggle"); return t ? { role: t.attrs.role, who: t.attrs.who } : null; });
  check("Esc adds the Dialog section without a speaker", who && who.role === "dialog" && !who.who, JSON.stringify(who));
  const J = await mk("Dia3", [P(T("Anfang text")), P(T("Ende"))]); await open(J); await caret("Anfang text", 6);
  await page.keyboard.press("Alt+a"); await page.waitForSelector(".cx-picker input"); await page.waitForTimeout(250); await page.keyboard.type("dialog"); await page.waitForTimeout(250); await page.keyboard.press("Enter"); await page.waitForTimeout(700);
  check("Dialog in the middle of text (no empty line): no question", (await page.$$(".cx-picker")).length === 0, "");
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? "\n" + failed + " failed" : "all passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
