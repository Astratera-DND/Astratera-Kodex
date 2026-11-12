/** Things that go "where the cursor is": Alt+A (add a section) and paste – in the open page and inside a full-size page card. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const ZOMBIE = "Zombie\nMedium Undead, Neutral Evil\nArmor Class 8\nHit Points 22 (3d8 + 9)\nSpeed 20 ft.\nSTR\nDEX\nCON\nINT\nWIS\nCHA\n13 (+1)\n6 (-2)\n16 (+3)\n3 (-4)\n6 (-2)\n5 (-3)\nSaving Throws WIS +0\nDamage Immunities Poison\nSenses Darkvision 60 ft., Passive Perception 8\nLanguages understands Common but can't speak\nChallenge 1/4 (XP 50; PB +2)\nTraits\nUndead Fortitude. If damage reduces the zombie to 0 hit points...\nActions\nSlam. Melee Attack Roll: +3, reach 5 ft. Hit: 5 (1d8 + 1) Bludgeoning damage.";
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-cursor-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message)); page.on("dialog", (d) => d.dismiss());
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", ...(t ? { content: [{ type: "text", text: t }] } : {}) });
  const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const roles = (doc) => doc.content.map((n) => (n.type === "toggle" ? n.attrs.role || "toggle" : n.type));
  const MARA = await mk({ title: "Mara Voss", type: "npc", doc: { type: "doc", content: [sec("summary", "Summary", P("Sum text.")), sec("history", "History", P("Hist text."))] } });
  const HD = await mk({ title: "Hafen", type: "city", doc: { type: "doc", content: [sec("description", "Description", P("Desc")), { type: "pageCard", attrs: { id: MARA, title: "Mara Voss", mode: "full" } }, sec("rumours", "Rumours", P("Rum"))] } });
  const NPC = await mk({ title: "Vladi", type: "npc", doc: { type: "doc", content: [sec("summary", "Summary", P("Vlad sum.")), sec("history", "History", P("Vlad hist.")), sec("secrets", "Secrets", P("Vlad secret."))] } });
  await page.evaluate(() => window.cx.reloadPages());
  const open = async (id) => { await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(900); };
  const ed = (scope) => `(${scope === "card" ? 'document.querySelector(".cx-pcard .ProseMirror").editor' : "window.codexApp.view.editor"})`;
  const caret = (scope, text, off) => page.evaluate(([scope, text, off]) => { const e = scope === "card" ? document.querySelector(".cx-pcard .ProseMirror").editor : window.codexApp.view.editor; let p = -1; e.state.doc.descendants((n, pos) => { if (n.isText && n.text === text) p = pos + off; }); e.commands.focus(); e.commands.setTextSelection(p); }, [scope, text, off]).then(() => page.waitForTimeout(200)); /* TipTap focuses on the next frame */
  const docOf = (scope) => page.evaluate((scope) => (scope === "card" ? document.querySelector(".cx-pcard .ProseMirror").editor : window.codexApp.view.editor).getJSON(), scope);
  const addSection = async (name) => { await page.keyboard.press("Alt+a"); await page.waitForSelector(".cx-modal input, .cx-picker input", { timeout: 4000 }); await page.waitForTimeout(250); await page.keyboard.type(name); await page.waitForTimeout(250); await page.keyboard.press("Enter"); await page.waitForTimeout(600); };
  const paste = (scope, text) => page.evaluate(([scope, text]) => { const el = scope === "card" ? document.querySelector(".cx-pcard .ProseMirror") : window.codexApp.view.editor.view.dom; const dt = new DataTransfer(); dt.setData("text/plain", text); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, [scope, text]);

  // --- Alt+A inside a card
  await open(HD); await page.waitForSelector(".cx-pcard .ProseMirror"); await page.waitForTimeout(600);
  await caret("card", "Sum text.", 3); await addSection("hooks");
  let main = await docOf("main"), card = await docOf("card");
  check("Alt+A in a card adds the section to the card's page, after the section the cursor is in", roles(card).join() === "summary,hooks,history", roles(card).join());
  check("…and not to the end of the page the card sits on", roles(main).join() === "description,pageCard,rumours", roles(main).join());
  await page.waitForTimeout(1200); const saved = await get(MARA); check("…and it is saved to the real page of the card", roles(saved.doc).join() === "summary,hooks,history", roles(saved.doc).join());
  // the cursor was in the card, then focus went to the title: Alt+A still goes where the cursor last was
  await caret("card", "Hist text.", 2); await page.focus(".cx-title"); await addSection("secrets");
  card = await docOf("card"); main = await docOf("main"); check("with the focus in the title, Alt+A goes to the editor you were last in", roles(card).join() === "summary,hooks,history,secrets" && roles(main).length === 3, roles(card).join() + " / " + roles(main).join());
  // main page text still takes it at the cursor
  await caret("main", "Desc", 2); await addSection("hooks"); main = await docOf("main"); check("Alt+A in the open page: after the section the cursor is in", roles(main).join() === "description,hooks,pageCard,rumours", roles(main).join());

  // --- paste goes to the cursor (card and page)
  await caret("card", "Sum text.", 4); await paste("card", "PASTED one\nPASTED two"); await page.waitForTimeout(300);
  const ctext = JSON.stringify(await docOf("card")); check("plain text pasted in a card lands at the cursor inside the card", /Sum PASTED one/.test(ctext) && /PASTED two/.test(ctext) && !JSON.stringify(await docOf("main")).includes("PASTED"), ctext.slice(0, 200));
  await caret("main", "Rum", 1); await paste("main", "MAIN one\nMAIN two"); await page.waitForTimeout(300);
  check("plain text pasted in the page lands at the cursor", /RMAIN one/.test(JSON.stringify(await docOf("main"))), "");

  // --- a pasted stat block: into the Stats section; a missing one is made where the cursor is (not at the end of the page)
  await open(NPC); await caret("main", "Vlad hist.", 3); await paste("main", ZOMBIE); await page.waitForTimeout(800);
  let d = await docOf("main"); check("a pasted stat block makes the Stats section after the section the cursor is in", roles(d).join() === "summary,history,stats,secrets", roles(d).join());
  await caret("main", "Vlad sum.", 3); await paste("main", ZOMBIE); await page.waitForTimeout(800);
  d = await docOf("main"); const stats = d.content.find((n) => n.attrs && n.attrs.role === "stats"); check("with a Stats section there, the next stat block is added to it", roles(d).join() === "summary,history,stats,secrets" && stats.content.filter((n) => n.type === "statBlock").length === 2, roles(d).join() + stats.content.map((n) => n.type));

  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\ncursor target ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
