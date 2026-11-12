/** "Resolve selection" (right-click): page names become mentions, history lines become timeline events. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping resolve test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-resolve-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const ZO = await mk({ title: "Zoran", type: "npc" }), HD = await mk({ title: "Hafen Dura", type: "location" }); await mk({ title: "Kael", type: "npc" }); await mk({ title: "Kael", type: "location" });
  const HOST = await mk({ title: "Chronik" });
  await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage(id), HOST); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const setDoc = async (content) => { await page.evaluate((c) => { const e = window.codexApp.view.editor; e.commands.setContent({ type: "doc", content: c }, true); }, content); await page.waitForTimeout(600); };
  // select [from text, to text] in the doc by searching the plain text of the paragraphs; null = everything
  const select = (fromText, toText) => page.evaluate(([f, t]) => { const e = window.codexApp.view.editor; const d = e.state.doc; let from = 0, to = d.content.size; if (f) { d.descendants((n, p) => { if (n.isText && n.text.includes(f) && !from) from = p + n.text.indexOf(f); }); } if (t) { d.descendants((n, p) => { if (n.isText && n.text.includes(t)) to = p + n.text.indexOf(t) + t.length; }); } e.commands.setTextSelection({ from: from || 1, to }); e.view.focus(); }, [fromText, toText]);
  const ctxMenu = async () => { await page.evaluate(() => { const el = document.querySelector(".cx-prose"); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 400, clientY: 300 })); }); await page.waitForSelector(".cx-at-menu"); };
  const pick = async (label) => { await page.locator(".cx-at-menu .cx-menu-item", { hasText: label }).click(); await page.waitForTimeout(400); const amb = await page.$(".cx-amb"); if (amb) { await page.click(".cx-amb [data-x]"); await page.waitForTimeout(300); } }; // a name shared by two pages now asks which one is meant – this test leaves them alone
  const tls = await page.evaluate(() => window.cx.tl.timelines.map((t) => t.scale + ":" + t.kind));
  check("there is a timeline with years to put events on", tls.some((t) => t.startsWith("linear")), tls.join());

  // --- 1. names
  await setDoc([P("Zoran segelte nach Hafen Dura, Zorans Schiff war alt. Kael wartete."), P("Zoran")]);
  await select(null, null); await ctxMenu();
  const items = await page.$$eval(".cx-at-menu .cx-menu-title", (n) => n.map((x) => x.textContent)); check("right-click on a selection offers to resolve it", items.some((x) => x.includes("names, dialog")), items.join());
  await pick("names, dialog");
  const m1 = await page.evaluate(() => { const o = []; window.codexApp.view.editor.state.doc.descendants((n) => { if (n.type.name === "pageMention") o.push(n.attrs.id); }); return o; });
  check("known page names become mentions (also with a genitive s)", m1.length === 4 && m1.filter((x) => x === "ZO").length === 0 && m1.filter((x) => x === ZO).length === 3 && m1.includes(HD), m1.length + " " + JSON.stringify(m1));
  const t1 = await page.evaluate(() => window.codexApp.view.editor.getText());
  check("names shared by two pages are left alone, the rest of the text stays", t1.includes("Kael wartete") && t1.includes("segelte nach"), t1);
  check("a toast says what happened", (await page.textContent(".cx-toast, .cx-toasts")).includes("4 names linked"), await page.textContent(".cx-toast, .cx-toasts").catch(() => "?"));
  await page.keyboard.press("Control+z"); await page.waitForTimeout(200); check("Ctrl+Z undoes all links at once", (await page.evaluate(() => { let n = 0; window.codexApp.view.editor.state.doc.descendants((x) => { if (x.type.name === "pageMention") n++; }); return n; })) === 0, "");
  await select("Hafen", "Dura"); await ctxMenu(); await pick("names, dialog");
  const m2 = await page.evaluate(() => { const o = []; window.codexApp.view.editor.state.doc.descendants((n) => { if (n.type.name === "pageMention") o.push(n.attrs.id); }); return o; }); check("only the selected part is resolved", m2.length === 1 && m2[0] === HD, JSON.stringify(m2));

  // --- 2. one history line -> event dialog
  await setDoc([P("Einleitung"), P("vor 300 Jahren: Der Riss öffnet sich. Zoran sah es als Erster."), P("Danach")]);
  await select("vor 300", "Erster."); await ctxMenu();
  const it2 = await page.$$eval(".cx-at-menu .cx-menu-title", (n) => n.map((x) => x.textContent)); check("a history line offers a timeline event", it2.some((x) => x.includes("timeline event")), it2.join());
  await pick("timeline event"); await page.waitForSelector(".cx-ev");
  check("the dialog opens with title, time and page prefilled", (await page.inputValue(".cx-ev input[name=title]")) === "Der Riss öffnet sich" && (await page.inputValue(".cx-ev input[name=when]")) === "300 years ago" && (await page.textContent(".cx-ev-chips")).includes("Chronik"), (await page.inputValue(".cx-ev input[name=title]")) + " | " + (await page.inputValue(".cx-ev input[name=when]")));
  check("the rest of the line is the detail text, names linked", (await page.$$eval(".cx-ev .cx-ev-text .cx-prose", (n) => n.map((x) => x.textContent).join())).includes("Zoran sah es") && (await page.$$(".cx-ev .cx-ev-text [data-id], .cx-ev .cx-ev-text .cx-mention")).length >= 1, "");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "resolve-dialog.png") });
  await page.fill(".cx-ev input[name=title]", "Der Riss öffnet sich!"); await page.click(".cx-ev button[type=submit]"); await page.waitForTimeout(600);
  const st = await page.evaluate(() => { const e = window.codexApp.view.editor; const o = []; e.state.doc.forEach((n) => o.push(n.type.name + ":" + (n.type.name === "timelineEvent" ? n.attrs.eventId : n.textContent))); return o; });
  check("saving replaces the line with an event block, the neighbours stay", st.length >= 3 && st[0] === "paragraph:Einleitung" && st[1].startsWith("timelineEvent:") && st[2] === "paragraph:Danach", JSON.stringify(st));
  const ev = await page.evaluate(() => window.cx.tl.events.find((e) => e.title === "Der Riss öffnet sich!"));
  check("the event is stored 300 years back, linked to this page, with the mention in its text", ev && ev.at === -300 && ev.pages.includes(HOST) && JSON.stringify(ev.doc).includes(ZO), JSON.stringify(ev));
  await page.waitForSelector(".cx-tle"); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "resolve-block.png") });

  // --- 3. cancelling the dialog changes nothing
  await setDoc([P("200-250 Jahre Der große Krieg")]); await select(null, null); await ctxMenu(); await pick("timeline event"); await page.waitForSelector(".cx-ev");
  check("a range is read: 250 → 200 years ago", (await page.inputValue(".cx-ev input[name=when]")) === "250 years ago" && (await page.inputValue(".cx-ev input[name=until]")) === "200 years ago", (await page.inputValue(".cx-ev input[name=when]")) + " → " + (await page.inputValue(".cx-ev input[name=until]")));
  await page.click(".cx-ev [data-act=cancel]"); await page.waitForTimeout(300);
  check("Cancel leaves the text as it was", (await page.evaluate(() => window.codexApp.view.editor.getText())).includes("200-250 Jahre"), "");

  // --- 4. several lines at once (with a detail line and a loose first line)
  const nBefore = await page.evaluate(() => window.cx.tl.events.length);
  await setDoc([P("Vorspann"), P("500 Jahre – Gründung von Hafen Dura"), P("Die Siedler kamen mit drei Schiffen."), P("100-120 Jahre: Pest"), P("nichts Besonderes 5 Jahre")]);
  await select(null, null); await ctxMenu(); await pick("timeline event"); await page.waitForSelector(".cx-modal");
  check("several lines ask for confirmation first", (await page.textContent(".cx-modal")).includes("Create 2 timeline events"), await page.textContent(".cx-modal"));
  await page.click(".cx-modal .cx-btn-primary, .cx-modal [data-act=ok]"); await page.waitForTimeout(800);
  const st4 = await page.evaluate(() => { const o = []; window.codexApp.view.editor.state.doc.forEach((n) => o.push(n.type.name === "timelineEvent" ? "E" : n.textContent)); return o; });
  check("the lines are replaced by blocks in order; the loose first line stays", st4[0] === "Vorspann" && st4[1] === "E" && st4.filter((x) => x === "E").length === 2, JSON.stringify(st4));
  const evs = await page.evaluate(() => window.cx.tl.events.slice().sort((a, b) => a.at - b.at).map((e) => [e.title, e.at, e.to, JSON.stringify(e.doc || "")]));
  const nA = evs.find((e) => e[0] === "Gründung von Hafen Dura"), nB = evs.find((e) => e[0] === "Pest");
  check("two events exist; the detail line went into the first, the range into the second", await page.evaluate(() => window.cx.tl.events.length) === nBefore + 2 && nA && nA[1] === -500 && nA[3].includes("drei Schiffen") && nA[3].includes(HD) && nB && nB[1] === -120 && nB[2] === -100, JSON.stringify(evs));

  // --- 5. a bullet list: all items consumed -> list replaced; partially -> items removed, blocks after the list
  const L = (...t) => ({ type: "bulletList", content: t.map((x) => ({ type: "listItem", content: [P(x)] })) });
  await setDoc([P("Liste"), L("10 Jahre: Eins", "20 Jahre: Zwei")]); await select(null, null); await ctxMenu(); await pick("timeline event"); await page.waitForSelector(".cx-modal"); await page.click(".cx-modal .cx-btn-primary, .cx-modal [data-act=ok]"); await page.waitForTimeout(800);
  const st5 = await page.evaluate(() => { const o = []; window.codexApp.view.editor.state.doc.forEach((n) => o.push(n.type.name === "timelineEvent" ? "E" : n.type.name)); return o; });
  check("a list that is fully resolved is replaced by the blocks", JSON.stringify(st5.slice(0, 3)) === JSON.stringify(["paragraph", "E", "E"]), JSON.stringify(st5));
  await setDoc([L("30 Jahre: Drei", "Etwas anderes"), P("Ende")]); await select("30 Jahre", "Drei"); await ctxMenu(); await pick("timeline event"); await page.waitForSelector(".cx-ev"); await page.click(".cx-ev button[type=submit]"); await page.waitForTimeout(700);
  const st6 = await page.evaluate(() => { const o = []; window.codexApp.view.editor.state.doc.forEach((n) => o.push(n.type.name === "timelineEvent" ? "E" : n.type.name + ":" + n.textContent)); return o; });
  check("a list with other items keeps them; the block follows the list", st6.length === 3 && st6[0] === "bulletList:Etwas anderes" && st6[1] === "E" && st6[2] === "paragraph:Ende", JSON.stringify(st6));

  // --- 6. partial selection inside a paragraph, and a non-history text via the explicit entry
  await setDoc([P("Chronik des Nordens 100 Jahre: Brand von Dura")]); await select("100 Jahre", "Dura"); await ctxMenu(); await pick("timeline event"); await page.waitForSelector(".cx-ev"); await page.click(".cx-ev button[type=submit]"); await page.waitForTimeout(700);
  const st7 = await page.evaluate(() => { const o = []; window.codexApp.view.editor.state.doc.forEach((n) => o.push(n.type.name === "timelineEvent" ? "E" : n.textContent)); return o; });
  check("a selection inside a paragraph is cut out; the rest of the paragraph stays", st7.length === 2 && st7[0].trim() === "Chronik des Nordens" && st7[1] === "E", JSON.stringify(st7));
  await setDoc([P("Die Gilde trifft sich im Geheimen")]); await select(null, null); await ctxMenu();
  const it8 = await page.$$eval(".cx-at-menu .cx-menu-title", (n) => n.map((x) => x.textContent)); check("plain text offers “Timeline event from selection…” explicitly", it8.some((x) => x.includes("Timeline event from selection")), it8.join());
  await pick("Timeline event from selection"); await page.waitForSelector(".cx-ev"); check("which opens the dialog with the text as title", (await page.inputValue(".cx-ev input[name=title]")).startsWith("Die Gilde trifft sich"), await page.inputValue(".cx-ev input[name=title]"));
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  // --- 7. shortcut and an empty selection
  await setDoc([P("Hafen Dura und Zoran")]); await select(null, null); await page.keyboard.press("Alt+r"); await page.waitForTimeout(400);
  check("Alt+R resolves without the menu", (await page.evaluate(() => { let n = 0; window.codexApp.view.editor.state.doc.descendants((x) => { if (x.type.name === "pageMention") n++; }); return n; })) === 2, "");
  await page.evaluate(() => window.codexApp.view.editor.commands.setTextSelection(1)); await page.evaluate(() => { document.querySelector(".cx-prose").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })); }); await page.waitForTimeout(200);
  check("an empty selection keeps the browser's own menu", (await page.$$(".cx-at-menu")).length === 0, "");
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} resolve check(s) FAILED` : "\nall resolve checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
