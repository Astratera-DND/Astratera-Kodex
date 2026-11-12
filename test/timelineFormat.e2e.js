/** History lines turned into timeline events keep their formatting (bold, bullet lists, numbered lists, several lines). */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping timeline format test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-tlformat-e2e-"));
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
  const pick = async (label) => { await page.locator(".cx-at-menu .cx-menu-item", { hasText: label }).click(); await page.waitForTimeout(400); };
  const tls = await page.evaluate(() => window.cx.tl.timelines.map((t) => t.scale + ":" + t.kind));
  check("there is a timeline with years to put events on", tls.some((t) => t.startsWith("linear")), tls.join());

  const B = (t) => ({ type: "text", text: t, marks: [{ type: "bold" }] });
  const li = (...c) => ({ type: "listItem", content: [{ type: "paragraph", content: c }] });
  const T = (t) => ({ type: "text", text: t });
  // a history line with bold text, details as a bullet list and a numbered list below
  await setDoc([P("Einleitung"),
    { type: "paragraph", content: [T("vor 300 Jahren: "), B("Der Riss"), T(" öffnet sich. Eine zweite Zeile, damit der Titel nicht gleich dem Text ist.")] },
    { type: "bulletList", content: [li(T("Erster Punkt")), li(B("Zweiter"), T(" Punkt"))] },
    { type: "orderedList", content: [li(T("Eins")), li(T("Zwei"))] },
    P("Danach")]);
  await select("vor 300", "Zwei"); await ctxMenu(); await pick("timeline event"); await page.waitForSelector(".cx-ev");
  const inner = await page.evaluate(() => { const ed = document.querySelector(".cx-ev .cx-ev-text .ProseMirror"); return ed ? { ul: ed.querySelectorAll("ul li").length, ol: ed.querySelectorAll("ol li").length, strong: [...ed.querySelectorAll("strong")].map((x) => x.textContent), text: ed.textContent } : null; });
  check("the dialog shows a bullet list with 2 items", inner && inner.ul === 2, JSON.stringify(inner));
  check("…and a numbered list with 2 items", inner && inner.ol === 2, JSON.stringify(inner));
  check("bold stays bold (also inside the line itself and in a list item)", inner && inner.strong.includes("Der Riss") && inner.strong.includes("Zweiter"), JSON.stringify(inner));
  check("the time prefix is not part of the details", inner && !inner.text.includes("vor 300"), JSON.stringify(inner));
  await page.click(".cx-ev button[type=submit]"); await page.waitForTimeout(600);
  const ev = await page.evaluate(() => window.cx.tl.events.find((e) => /Riss/.test(e.title)));
  const types = ev && ev.doc ? JSON.stringify(ev.doc) : "";
  check("the stored event keeps bulletList, orderedList and bold", /"bulletList"/.test(types) && /"orderedList"/.test(types) && /"bold"/.test(types), types);
  check("the event text for export still has the lines", ev && /Erster Punkt/.test(ev.text) && /Zwei/.test(ev.text), JSON.stringify(ev && ev.text));
  const st = await page.evaluate(() => { const o = []; window.codexApp.view.editor.state.doc.forEach((n) => o.push(n.type.name)); return o; });
  check("the lines and both lists are replaced by one event block", JSON.stringify(st) === JSON.stringify(["paragraph", "timelineEvent", "paragraph"]), JSON.stringify(st));

  // two events in one go: the bullets stay with the right event
  await setDoc([P("10 Jahre: Eins"), { type: "bulletList", content: [li(T("a1")), li(T("a2"))] }, P("20 Jahre: Zwei"), { type: "bulletList", content: [li(T("b1"))] }]);
  await select(null, null); await ctxMenu(); await pick("timeline event"); await page.waitForSelector(".cx-modal, .cx-confirm, .cx-dialog", { timeout: 5000 }).catch(() => {});
  const ok = await page.locator(".cx-modal button", { hasText: /Create/ }).first(); if (await ok.count()) await ok.click(); await page.waitForTimeout(800);
  const evs = await page.evaluate(() => window.cx.tl.events.filter((e) => /^(Eins|Zwei)$/.test(e.title)).map((e) => ({ t: e.title, d: JSON.stringify(e.doc) })));
  const e1 = evs.find((e) => e.t === "Eins"), e2 = evs.find((e) => e.t === "Zwei");
  check("each event gets its own bullets", e1 && e2 && /a1/.test(e1.d) && /a2/.test(e1.d) && !/b1/.test(e1.d) && /b1/.test(e2.d) && /bulletList/.test(e2.d), JSON.stringify(evs));
  // the timeline lanes with "Titles + text" show the lists as lists
  await page.evaluate(() => localStorage.setItem("cx.tl.text", "1")); await page.click('[data-nav="timeline"]'); await page.waitForSelector("[data-tl=history]"); await page.click("[data-tl=history]"); await page.click("[data-mode=lanes]").catch(() => {}); await page.waitForSelector(".cx-tl-ev"); await page.waitForTimeout(500);
  const card = await page.evaluate(() => { const c = [...document.querySelectorAll(".cx-tl-ev")].find((x) => /Riss/.test(x.textContent)); const t = c && c.querySelector(".cx-tl-ev-text"); return t ? { li: t.querySelectorAll("ul li").length, ol: t.querySelectorAll("ol li").length, text: t.textContent } : null; });
  check("event cards in text mode show bullet lists, not one block", card && card.li === 2 && card.ol === 2 && /Erster Punkt/.test(card.text), JSON.stringify(card));
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  if (failed) { console.log("\n" + failed + " timeline format check(s) FAILED"); process.exit(1); }
  console.log("\nall timeline format checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
