/** Alt+A with text selected: the text goes into the new section, which sits where the first selected line was. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-wrap-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const UL = (items) => ({ type: "bulletList", content: items.map((t) => ({ type: "listItem", content: [P(t)] })) });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const open = async (id) => { await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage("home"); await new Promise((r) => setTimeout(r, 250)); window.codexApp.openPage(id); }, id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(700); };
  const sel = (a, z) => page.evaluate(([a, z]) => { const ed = window.codexApp.view.editor; let from = null, to = null; ed.state.doc.descendants((n, pos) => { if (n.isTextblock) { const t = n.textContent; if (from == null && t.includes(a)) from = pos + 1 + t.indexOf(a); if (t.includes(z)) to = pos + 1 + t.indexOf(z) + z.length; } }); ed.commands.focus(); ed.commands.setTextSelection({ from, to }); }, [a, z]);
  const shape = () => page.evaluate(() => window.codexApp.view.editor.getJSON().content.map((n) => n.type === "toggle" ? "toggle:" + (n.attrs.role || "") + "[" + n.content.map((c) => c.type === "paragraph" ? (c.content || []).map((x) => x.text).join("") : c.type).join("|") + "]" : n.type === "paragraph" ? (n.content || []).map((x) => x.text).join("") : n.type));
  const choose = async (word) => { await page.waitForSelector(".cx-picker input"); await page.fill(".cx-picker input", word); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForTimeout(500); };

  const pg = await mk({ title: "Ort", type: "location", doc: { type: "doc", content: [P("Eins"), P("Zwei"), UL(["a", "b"]), P("Drei"), P("Vier")] } }); await open(pg);
  await sel("Zwei", "Drei"); await page.keyboard.press("Alt+a"); await choose("secrets");
  let s = await shape(); check("selected blocks moved INTO the section, which sits at the first selected line", s.join(" ; ") === "Eins ; toggle:secrets[Secrets|Zwei|bulletList|Drei] ; Vier", s.join(" ; "));

  // part of a paragraph: that part goes into the section, put after the paragraph
  await mk({}); const pg2 = await mk({ title: "Ort2", type: "location", doc: { type: "doc", content: [P("Der Hafen riecht nach Öl und Salz."), P("Ende")] } }); await open(pg2);
  await sel("riecht nach Öl", "riecht nach Öl"); await page.keyboard.press("Alt+a"); await choose("hooks");
  s = await shape(); check("part of a paragraph: cut out into the section right after it", s.length === 3 && s[0] === "Der Hafen  und Salz." && /^toggle:hooks\[.*riecht nach Öl\]$/.test(s[1]) && s[2] === "Ende", s.join(" ; "));

  // a selection inside a list takes the whole list
  const pg3 = await mk({ title: "Ort3", type: "location", doc: { type: "doc", content: [P("Kopf"), UL(["x1", "x2", "x3"])] } }); await open(pg3);
  await sel("x2", "x2"); await page.keyboard.press("Alt+a"); await choose("notes");
  s = await shape(); check("a selection inside a list moves the whole list", s.join(" ; ") === "Kopf ; toggle:notes[Notes|bulletList]", s.join(" ; "));

  // no selection: as before
  const pg4 = await mk({ title: "Ort4", type: "location", doc: { type: "doc", content: [P("Nur Text")] } }); await open(pg4);
  await page.click(".cx-prose p"); await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(200); await page.keyboard.press("Alt+a"); await choose("rumours");
  s = await shape(); check("without a selection a new empty section is added after the line", s[0] === "Nur Text" && /^toggle:rumours/.test(s[1]), s.join(" ; "));
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nwrap section ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
