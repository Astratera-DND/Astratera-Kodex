/** Ideas: store/API, quick capture (Alt+I once = Inbox, twice = this page), side panel (complete / copy / insert), Inbox view, polling. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping ideas test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-ideas-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const base = `http://127.0.0.1:${port}`; const H = { "Content-Type": "application/json", Cookie: "" };
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`${base}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json(), [m, u, body]);
  // --- API
  const a = await j("POST", "/api/ideas", { text: "  Api idea  " });
  check("API: add trims and lands in the Inbox", a.text === "Api idea" && a.pageId === null && !a.done, JSON.stringify(a));
  const empty = await page.evaluate(async () => (await fetch("/api/ideas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "   " }) })).status);
  check("API: empty idea is rejected", empty >= 400, empty);
  const d = await j("PATCH", "/api/ideas/" + a.id, { done: true });
  check("API: done sets doneAt", d.done === true && !!d.doneAt, JSON.stringify(d));
  await j("DELETE", "/api/ideas/" + a.id);
  check("API: delete", (await j("GET", "/api/ideas")).length === 0);
  // --- pages
  const mk = (title) => page.evaluate(async (title) => { const pg = { id: crypto.randomUUID(), title, kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }] } }; window.cx.upsertMeta(await (await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) })).json()); return pg.id; }, title);
  const p1 = await mk("Captain Vex"), p2 = await mk("Other NPC");
  await page.evaluate((id) => window.codexApp.openPage(id), p1); await page.waitForSelector(".cx-title, .cx-page"); await page.waitForTimeout(300);
  // --- quick capture: once -> Inbox
  await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap"); await page.waitForTimeout(100);
  check("Alt+I opens the capture box targeting the Inbox", /inbox/i.test(await page.textContent(".cx-cap")), await page.textContent(".cx-cap"));
  await page.keyboard.type("Global idea: a mysterious signal"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(400);
  check("capture box closes after saving", (await page.$$(".cx-cap")).length === 0);
  let ideas = await j("GET", "/api/ideas");
  check("single tap saved to the global Inbox", ideas.length === 1 && ideas[0].pageId === null && ideas[0].text.startsWith("Global idea"), JSON.stringify(ideas));
  // --- double tap -> this page
  await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap"); await page.keyboard.press("Alt+i"); await page.waitForTimeout(250);
  check("second Alt+I switches target to this page", (await page.$$eval(".cx-cap-targets .cx-chip.is-on", (n) => n.map((x) => x.dataset.t))).join() === "page");
  await page.keyboard.type("Vex owes a debt"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(400);
  ideas = await j("GET", "/api/ideas");
  check("double tap saved to the current page", ideas.some((i) => i.pageId === p1 && i.text === "Vex owes a debt"), JSON.stringify(ideas));
  // third press goes back to Inbox, Esc cancels
  await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap"); await page.keyboard.press("Alt+i"); await page.keyboard.press("Alt+i"); await page.waitForTimeout(250);
  check("third press returns to the Inbox", (await page.$$eval(".cx-cap-targets .cx-chip.is-on", (n) => n.map((x) => x.dataset.t))).join() === "inbox");
  await page.keyboard.type("never saved"); await page.keyboard.press("Escape"); await page.waitForTimeout(250);
  check("Esc cancels without saving", (await j("GET", "/api/ideas")).length === 2 && (await page.$$(".cx-cap")).length === 0);
  // clicking the chip also switches
  await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap"); await page.waitForTimeout(150); await page.locator(".cx-cap-targets [data-t=page]").dispatchEvent("mousedown"); await page.waitForTimeout(200);
  check("clicking the target chip switches too", (await page.$$eval(".cx-cap-targets .cx-chip.is-on", (n) => n.map((x) => x.dataset.t))).join() === "page");
  await page.keyboard.press("Escape"); await page.waitForTimeout(200);
  // --- badge
  check("topbar badge shows open ideas of this page", (await page.textContent("#btn-ideas .cx-badge")).trim() === "1", await page.textContent("#btn-ideas"));
  // --- panel
  await page.keyboard.press("Alt+Shift+I"); await page.waitForSelector(".cx-ideas-panel .cx-idea"); await page.waitForTimeout(200);
  check("Alt+Shift+I opens the panel with this page's idea", (await page.$$eval(".cx-ideas-panel .cx-idea-ed", (n) => n.map((x) => x.textContent.trim()))).join("|") === "Vex owes a debt");
  await page.click(".cx-ideas-panel [data-tab=inbox]"); await page.waitForTimeout(150);
  check("Inbox tab lists the global idea", (await page.textContent(".cx-ideas-panel .cx-idea-list")).includes("mysterious signal"));
  await page.click(".cx-ideas-panel [data-tab=page]"); await page.waitForTimeout(150);
  // add inside panel
  await page.click(".cx-ideas-panel .cx-idea-addbox .ProseMirror"); await page.keyboard.type("Added from panel"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(500);
  check("adding in the page tab attaches to the page", (await j("GET", "/api/ideas")).some((i) => i.pageId === p1 && i.text === "Added from panel"));
  // rich text: list + bold inside an idea, saved as a document
  await page.click(".cx-ideas-panel .cx-idea-addbox .ProseMirror"); await page.keyboard.type("Shopping list"); await page.keyboard.press("Enter"); await page.keyboard.type("- first"); await page.keyboard.press("Enter"); await page.keyboard.type("second"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(500);
  const rich = (await j("GET", "/api/ideas")).find((i) => i.text.startsWith("Shopping list"));
  check("idea keeps rich text (bullet list) as a document", !!rich && JSON.stringify(rich.doc).includes("bulletList") && /first\nsecond|first[\s\S]*second/.test(rich.text), JSON.stringify(rich));
  check("plain text version is stored alongside", rich.text.includes("Shopping list") && rich.text.includes("second"));
  // edit an existing idea in place
  await page.locator(".cx-ideas-panel .cx-idea", { hasText: "Added from panel" }).locator(".ProseMirror").click(); await page.keyboard.press("End"); await page.keyboard.type(" (edited)"); await page.waitForTimeout(1200);
  check("editing an idea in place saves it", (await j("GET", "/api/ideas")).some((i) => i.text === "Added from panel (edited)"));
  // copy
  await page.locator(".cx-ideas-panel .cx-idea", { hasText: "Vex owes" }).locator("[data-a=copy]").click(); await page.waitForTimeout(200);
  check("Copy puts the idea text on the clipboard", (await page.evaluate(() => navigator.clipboard.readText())) === "Vex owes a debt");
  // insert
  await page.locator(".cx-ideas-panel .cx-idea", { hasText: "Vex owes" }).locator("[data-a=insert]").click(); await page.waitForTimeout(300);
  check("Insert writes the text into the page", (await page.evaluate(() => window.codexApp.view.editor.getText())).includes("Vex owes a debt"));
  await page.locator(".cx-ideas-panel .cx-idea", { hasText: "Shopping list" }).locator("[data-a=copy]").click(); await page.waitForTimeout(250);
  const html = await page.evaluate(async () => { const items = await navigator.clipboard.read(); const it = items[0]; return it.types.includes("text/html") ? await (await it.getType("text/html")).text() : ""; });
  check("Copy also puts formatted HTML on the clipboard", /<ul/.test(html) && html.includes("second"), html.slice(0, 120));
  await page.locator(".cx-ideas-panel .cx-idea", { hasText: "Shopping list" }).locator("[data-a=insert]").click(); await page.waitForTimeout(300);
  check("Insert keeps the list structure", await page.evaluate(() => { const d = window.codexApp.view.editor.getJSON(); return JSON.stringify(d).includes("bulletList"); }));
  // complete
  await page.locator(".cx-ideas-panel .cx-idea", { hasText: "Vex owes" }).locator("[data-a=check]").click(); await page.waitForTimeout(400);
  const done = (await j("GET", "/api/ideas")).find((i) => i.text === "Vex owes a debt");
  check("Mark complete stores done and removes it from the open list", done.done && !(await page.textContent(".cx-ideas-panel .cx-idea-list")).includes("Vex owes"));
  check("badge updates", (await page.textContent("#btn-ideas .cx-badge")).trim() === "2", await page.textContent("#btn-ideas .cx-badge"));
  // kinds: remember for later / this session
  await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap"); await page.waitForTimeout(150); await page.locator(".cx-cap-kinds [data-k=later]").dispatchEvent("mousedown"); await page.keyboard.type("Ask the baron about the ledger"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(500);
  await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap"); await page.waitForTimeout(150); await page.keyboard.type("plain default"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(500);
  const all = await j("GET", "/api/ideas");
  check("capture kinds: 'Remember for later' is stored, default stays idea", all.find((i) => i.text.startsWith("Ask the baron")).kind === "later" && all.find((i) => i.text === "plain default").kind === "idea");
  // selection with formatting becomes the start of a new idea (rich)
  await page.evaluate((id) => window.codexApp.openPage(id), p1); await page.waitForTimeout(600);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.commands.setContent({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Bold clue", marks: [{ type: "bold" }] }] }] }); ed.commands.selectAll(); });
  await page.waitForTimeout(200); await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap .ProseMirror"); await page.waitForTimeout(250);
  check("selected text (with formatting) is pre-filled into the capture box", await page.$eval(".cx-cap .ProseMirror", (n) => !!n.querySelector("strong") && n.textContent.includes("Bold clue")));
  await page.keyboard.press("Escape"); await page.waitForTimeout(200);
  // source tag: selecting text and marking it "later" remembers where it came from
  await page.evaluate((id) => window.codexApp.openPage(id), p1); await page.waitForTimeout(600);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.commands.setContent({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Intro paragraph." }] }, { type: "toggle", attrs: { open: false, level: 0 }, content: [{ type: "paragraph", content: [{ type: "text", text: "Hidden toggle" }] }, { type: "paragraph", content: [{ type: "text", text: "The baron hides a second ledger behind the altar" }] }] }] }, true); });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; let from = 0; ed.state.doc.descendants((n, pos) => { if (n.isText && n.text.startsWith("The baron")) from = pos; }); ed.commands.setTextSelection({ from, to: from + 24 }); });
  await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap"); await page.waitForTimeout(150); await page.locator(".cx-cap-kinds [data-k=later]").dispatchEvent("mousedown"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(500);
  const withSrc = (await j("GET", "/api/ideas")).find((i) => i.kind === "later" && i.source && i.source.quote);
  check("idea made from a selection remembers page and quote", !!withSrc && withSrc.source.pageId === p1 && withSrc.source.quote === "The baron hides a second", JSON.stringify(withSrc && withSrc.source));
    await page.evaluate((id) => window.codexApp.openPage(id), p2); await page.waitForTimeout(500); await page.click("[data-nav=ideas]"); await page.waitForSelector(".cx-src"); await page.waitForTimeout(300);
  check("Inbox shows a source tag next to the text", (await page.$$eval(".cx-src", (n) => n.map((x) => x.textContent))).some((t) => t.includes("Captain Vex")));
  check("a 'Later' idea waits in its own fold instead of the main list", (await page.$$(".cx-home.cx-ideas [data-toggle-later]")).length === 1 && !(await page.$$eval(".cx-idea-list > .cx-idea-group .cx-idea-ed, .cx-idea-group .cx-idea-ed", (n) => n.map((x) => x.textContent)).then((a) => a.join("|").includes("The baron hides"))), String(await page.$$eval("[data-toggle-later]", (n) => n.length)));
  await page.click(".cx-home.cx-ideas [data-toggle-later]"); await page.waitForTimeout(250);
  await page.locator(".cx-idea", { hasText: "The baron hides" }).locator(".cx-src").first().click(); await page.waitForTimeout(1200);
  const jumped = await page.evaluate(() => { const ed = window.codexApp.view && window.codexApp.view.editor; if (!ed) return null; const { from, to } = ed.state.selection; return { text: ed.state.doc.textBetween(from, to), open: ed.state.doc.child(1).attrs.open }; });
  check("clicking the tag opens the page, unfolds the toggle and selects the passage", jumped && jumped.text === "The baron hides a second" && jumped.open === true, JSON.stringify(jumped));
  // navigation re-targets the panel
  await page.evaluate((id) => window.codexApp.openPage(id), p2); await page.waitForTimeout(500);
  check("panel follows navigation (other page has none)", (await page.textContent(".cx-ideas-panel")).includes("No open ideas for this page"));
  await page.keyboard.press("Escape"); await page.waitForTimeout(200);
  check("Esc closes the panel", await page.$eval("#peek", (n) => n.hidden));
  // --- other window writes -> poll/focus refresh
  await j("POST", "/api/ideas", { text: "From the capture window" });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  // the refresh on focus waits a moment on purpose (so that waking from standby is gentle)
  await page.waitForFunction(() => window.cx.ideas.some((i) => i.text === "From the capture window"), null, { timeout: 4000 }).catch(() => {});
  check("ideas written elsewhere show up (focus refresh)", await page.evaluate(() => window.cx.ideas.some((i) => i.text === "From the capture window")));
  // --- Inbox view
  await page.click("[data-nav=ideas]"); await page.waitForSelector(".cx-ideas-view, .cx-idea"); await page.waitForTimeout(300);
  const txt = await page.textContent("#content, .cx-content, body");
  await page.click("[data-kind=later]"); await page.waitForTimeout(300);
  check("Inbox kind filter shows only 'later' notes", (await page.$$eval(".cx-idea-list .cx-idea-ed", (n) => n.map((x) => x.textContent.trim()))).sort().join("|") === "Ask the baron about the ledger|The baron hides a second", await page.$$eval(".cx-idea-list .cx-idea-ed", (n) => n.map((x) => x.textContent.trim())).then((a) => JSON.stringify(a)));
  await page.click("[data-kind=later]"); await page.waitForTimeout(300); // clicking the active kind again shows all kinds
  check("Inbox view lists global ideas", txt.includes("mysterious signal") && txt.includes("From the capture window"));
  check("Inbox view shows page ideas with their page", txt.includes("Added from panel") && txt.includes("Captain Vex"));
  await page.screenshot({ path: process.env.SHOT_DIR ? path.join(process.env.SHOT_DIR, "ideas-inbox.png") : "/tmp/ideas-inbox.png" });
  // @ mention menu shows the cover of a page
  const cov = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), title: "Covered Entity", kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [], cover: { src: "assets/none.png", posY: 50 }, doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); return pg.id; });
  await page.evaluate((id) => window.codexApp.openPage(id), p2); await page.waitForTimeout(600); await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(200);
  await page.keyboard.type(" @Covered"); await page.waitForTimeout(700);
  check("@ menu shows the cover as a small thumbnail", !!(await page.$(".cx-menu .cx-thumb")));
  await page.keyboard.press("Escape");
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} FAILED` : "\nall ideas tests passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
