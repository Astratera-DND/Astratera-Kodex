/** v0.42: a section lands exactly at the cursor (cutting the block, also at Shift+Enter lines); Alt+A in the Concepts viewer; Alt+L block link; synced blocks ask for a name and the picker shows long names. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-cs-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://127.0.0.1:${port}` });
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const T = (t) => ({ type: "text", text: t }); const P = (...c) => ({ type: "paragraph", content: c.length ? c : [] }); const BR = { type: "hardBreak" };
  const mk = (title, content, extra = {}) => page.evaluate(async ([title, content, extra]) => { const pg = { id: crypto.randomUUID(), kind: "page", title, type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content }, ...extra }; await window.cxApi.createPage(pg); return pg.id; }, [title, content, extra]);
  const open = async (id) => { await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, id); await page.waitForFunction((id) => window.codexApp.view && window.codexApp.view.id === id && window.codexApp.view.editor, id); await page.waitForTimeout(700); };
  const E = "window.codexApp.view.editor";
  const caret = (text, off) => page.evaluate(([text, off]) => { const e = window.codexApp.view.editor; let p = -1; e.state.doc.descendants((n, pos) => { if (n.isText && n.text === text) p = pos + off; }); e.commands.focus(); e.commands.setTextSelection(p); }, [text, off]).then(() => page.waitForTimeout(200));
  const outline = () => page.evaluate(() => window.codexApp.view.editor.getJSON().content.map((n) => n.type === "toggle" ? "§" + ((n.attrs && n.attrs.role) || "") : n.type === "paragraph" ? "p:" + (n.content || []).map((c) => c.type === "hardBreak" ? "|" : c.text).join("") : n.type === "bulletList" ? "ul:" + n.content.map((li) => li.textContent || (li.content || []).map((p) => (p.content || []).map((c) => c.text).join("")).join("")).join(",") : n.type));
  const addSection = async (name) => { await page.keyboard.press("Alt+a"); await page.waitForSelector(".cx-picker input", { timeout: 4000 }); await page.waitForTimeout(250); await page.keyboard.type(name); await page.waitForTimeout(250); await page.keyboard.press("Enter"); await page.waitForTimeout(600); };

  // ---- 1. section exactly at the cursor
  const A = await mk("Cut", [P(T("eins")), P(T("Zeile A"), BR, T("Zeile B"), BR, T("Zeile C")), P(T("ende"))]);
  await open(A); await caret("Zeile A", 7); await addSection("hooks");
  let o = await outline(); check("cursor at the end of a line of a Shift+Enter paragraph: the paragraph is cut right there", o.join(" / ") === "p:eins / p:Zeile A / §hooks / p:Zeile B|Zeile C / p:ende", o.join(" / "));
  await open(A); await caret("Zeile B", 7);
  const A2 = await mk("Cut2", [P(T("alpha beta"))]); await open(A2); await caret("alpha beta", 5); await addSection("hooks");
  o = await outline(); check("cursor in the middle of a paragraph: it is cut in two", o.join(" / ") === "p:alpha / §hooks / p: beta" || o.join(" / ") === "p:alpha  / §hooks / p:beta", o.join(" / "));
  const A3 = await mk("Cut3", [P(T("erste")), P(T("zweite"))]); await open(A3); await caret("erste", 5); await addSection("hooks");
  o = await outline(); check("cursor at the end of a block: no empty pieces", o.join(" / ") === "p:erste / §hooks / p:zweite", o.join(" / "));
  await open(A3); await caret("zweite", 0);
  const A4 = await mk("Cut4", [P(T("erste")), P(T("zweite"))]); await open(A4); await caret("zweite", 0); await addSection("hooks");
  o = await outline(); check("cursor at the start of a block: the section goes before it", o.join(" / ") === "p:erste / §hooks / p:zweite", o.join(" / "));
  const A5 = await mk("Cut5", [{ type: "bulletList", content: [1, 2, 3].map((n) => ({ type: "listItem", content: [P(T("punkt" + n))] })) }, P(T("danach"))]); await open(A5); await caret("punkt2", 6); await addSection("hooks");
  o = await outline(); check("cursor in a list: the list is cut after that item", o.join(" / ") === "ul:punkt1,punkt2 / §hooks / ul:punkt3 / p:danach", o.join(" / "));
  const A6 = await mk("Cut6", [{ type: "toggle", attrs: { open: true, level: 0, role: "summary" }, content: [P(T("Zusammenfassung")), P(T("body eins")), P(T("body zwei"))] }, P(T("danach"))]); await open(A6); await caret("body eins", 3); await addSection("hooks");
  o = await outline(); check("cursor inside another section: the new one goes after that section", o.join(" / ") === "§summary / §hooks / p:danach", o.join(" / "));
  check("one undo takes the section and the cut away again", await (async () => { await page.keyboard.press("Control+z"); await page.waitForTimeout(300); const u = await outline(); return u.join(" / ") === "§summary / p:danach"; })(), (await outline()).join(" / "));
  const A7 = await mk("Cut7", [P(T("Kopf"))]); await open(A7); await caret("Kopf", 2);
  await page.evaluate(() => { const e = window.codexApp.view.editor; let p = 0; e.state.doc.descendants((n, pos) => { if (n.isText) p = pos; }); e.chain().focus().setTextSelection(p + 2).run(); e.commands.setNode("paragraph"); });
  // block ids are not copied to the second half
  await page.evaluate(() => { const e = window.codexApp.view.editor; e.view.dispatch(e.state.tr.setNodeMarkup(0, undefined, { ...e.state.doc.child(0).attrs, bid: "b_test1" })); });
  await caret("Kopf", 2); await addSection("hooks");
  check("the second half of a cut block gets no copy of the block id", await page.evaluate(() => { const ids = []; window.codexApp.view.editor.state.doc.descendants((n) => { if (n.attrs && n.attrs.bid) ids.push(n.attrs.bid); }); return ids.length === 1; }), "");

  // ---- 2. Alt+L
  const L = await mk("Linkziel", [P(T("Anfang")), P(T("Das gesuchte Ziel")), P(), P(T("Schluss"))]); await open(L); await caret("Das gesuchte Ziel", 4);
  await page.keyboard.press("Alt+l"); await page.waitForSelector(".cx-picker .cx-picker-item.is-active");
  check("Alt+L: the picker opens with the line of the cursor preselected", (await page.$eval(".cx-picker .cx-picker-item.is-active", (n) => n.textContent)).includes("Das gesuchte Ziel"), "");
  await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  const url = await page.evaluate(() => navigator.clipboard.readText()); const bid = (/block=(b_\w+)/.exec(url) || [])[1];
  check("the block link is on the clipboard and the block carries that id", !!bid && await page.evaluate((bid) => { let ok = false; window.codexApp.view.editor.state.doc.descendants((n) => { if (n.attrs && n.attrs.bid === bid && n.textContent === "Das gesuchte Ziel") ok = true; }); return ok; }, bid), url);
  // an empty line: the closest block before it is preselected
  await page.evaluate(() => { const e = window.codexApp.view.editor; let p = -1; e.state.doc.forEach((n, off, i) => { if (i === 2) p = off + 1; }); e.commands.focus(); e.commands.setTextSelection(p); }); await page.waitForTimeout(200);
  await page.keyboard.press("Alt+l"); await page.waitForSelector(".cx-picker .cx-picker-item.is-active");
  check("Alt+L on an empty line preselects the closest block", /Das gesuchte Ziel|Schluss/.test(await page.$eval(".cx-picker .cx-picker-item.is-active", (n) => n.textContent)), "");
  await page.keyboard.press("Escape"); await page.waitForTimeout(200);
  // the selection toolbar button
  await caret("Anfang", 0); await page.evaluate(() => { const e = window.codexApp.view.editor; let p = -1; e.state.doc.descendants((n, pos) => { if (n.isText && n.text === "Anfang") p = pos; }); e.commands.setTextSelection({ from: p, to: p + 6 }); }); await page.waitForTimeout(300);
  await page.waitForSelector('.cx-toolbar[style*="flex"] [data-n=blocklink]'); await page.click('.cx-toolbar[style*="flex"] [data-n=blocklink]'); await page.waitForSelector(".cx-picker .cx-picker-item.is-active");
  check("the selection toolbar has a block-link button that opens the same picker", (await page.$eval(".cx-picker .cx-picker-item.is-active", (n) => n.textContent)).includes("Anfang"), "");
  await page.keyboard.press("Enter"); await page.waitForTimeout(300);
  // paste it on another page: chip
  const Z = await mk("Notizen", [P(T("hier:"))]); await open(Z); await caret("hier:", 5);
  await page.evaluate((u) => { const el = window.codexApp.view.editor.view.dom; const dt = new DataTransfer(); dt.setData("text/plain", u); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, await page.evaluate(() => navigator.clipboard.readText())); await page.waitForTimeout(600);
  check("pasting the copied link pastes the link chip", (await page.$$(".ProseMirror a.cx-mention")).length === 1, "");

  // ---- 3. Alt+A in the Concepts viewer
  const C1 = await mk("Wie Portale funktionieren", [P(T("Kurz erklärt."))], { type: "concept", conceptCat: null });
  await page.evaluate(async () => { await window.cx.reloadPages(); window.codexApp.openPage("concepts"); }); await page.waitForSelector(".cx-cv-item", { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(600);
  if (await page.$("[data-edit]")) await page.click("[data-edit]"); await page.waitForTimeout(500);
  await page.waitForSelector(".cx-cv-ed .ProseMirror", { timeout: 6000 }).catch(() => {});
  if (await page.$(".cx-cv-ed .ProseMirror")) {
    await page.click(".cx-cv-ed .ProseMirror p"); await page.keyboard.press("Alt+a");
    const opened = await page.waitForSelector(".cx-picker input", { timeout: 3000 }).then(() => true).catch(() => false);
    check("Alt+A works in the text of a concept in the Concepts viewer", opened, "");
    if (opened) { await page.keyboard.type("hooks"); await page.waitForTimeout(200); await page.keyboard.press("Enter"); await page.waitForTimeout(700); check("… and the section lands in that concept", await page.evaluate(() => document.querySelector(".cx-cv-ed .ProseMirror").editor.getJSON().content.some((n) => n.type === "toggle" && n.attrs.role === "hooks")), ""); }
  } else check("the Concepts viewer shows the concept editor", false, "no editor");

  // ---- 4. synced blocks: a new one asks for its name; long names show in the picker
  const S = await mk("Sync", [P(T("text"))]); await open(S); await caret("text", 4);
  await page.keyboard.press("Enter"); await page.keyboard.type("/Synced block (new)"); await page.waitForTimeout(300); await page.keyboard.press("Enter");
  await page.waitForSelector(".cx-modal input", { timeout: 3000 }); check("a new synced block asks for its name", /name/i.test(await page.$eval(".cx-modal", (n) => n.textContent)), "");
  await page.keyboard.type("Mara – Hafenkontakt, die alles über die Schmuggler im Nordbecken weiß und nichts verrät"); await page.keyboard.press("Enter"); await page.waitForTimeout(700);
  const nm = await page.$eval(".cx-synced-name", (n) => n.textContent); check("the block has that name", nm.startsWith("Mara – Hafenkontakt"), nm);
  await page.click(".cx-synced-body .ProseMirror"); await page.keyboard.type("Sie kennt jeden Kai und jede Fähre im Hafen von Astratera und hat überall Ohren und Augen sitzen."); await page.waitForTimeout(900);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.keyboard.press("Enter"); await page.keyboard.type("/Synced block (existing)"); await page.waitForTimeout(300); await page.keyboard.press("Enter");
  await page.waitForSelector(".cx-picker .cx-picker-item", { timeout: 3000 }); await page.waitForTimeout(300);
  const row = await page.evaluate(() => { const t = [...document.querySelectorAll(".cx-picker-item")].map((r) => r.querySelector(".cx-picker-title")).find((x) => x && x.textContent.startsWith("Mara")); return t ? { w: t.getBoundingClientRect().width, sw: t.scrollWidth } : null; });
  check("the existing-block picker shows long names (not only “used in”)", !!row && row.w > 120, JSON.stringify(row));
  await page.keyboard.press("Escape");

  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); console.log(failed ? failed + " failed" : "cursor section ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
