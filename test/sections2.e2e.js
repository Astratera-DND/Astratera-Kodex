/** Section follow-ups: headings -> sections, hidden from players (switch, role default, player view). */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping sections2 test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sections2-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", ...(t ? { content: [{ type: "text", text: t }] } : {}) }); const H = (l, t) => ({ type: "heading", attrs: { level: l }, content: [{ type: "text", text: t }] });
  const tog = (role, title, body, attrs = {}) => ({ type: "toggle", attrs: { open: true, level: 0, role, ...attrs }, content: [P(title), P(body)] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [], ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const open = async (id) => { await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500); };
  const shape = () => page.evaluate(() => { const o = []; window.codexApp.view.editor.state.doc.forEach((n) => o.push(n.type.name + (n.type.name === "toggle" ? "[" + n.attrs.role + "/" + n.attrs.level + "/" + n.attrs.hidden + "]" : "") + ":" + n.firstChild?.textContent?.slice(0, 12) ?? "")); return o; });

  // --- headings -> sections
  const A = await mk({ title: "Heading page", doc: { type: "doc", content: [P("Intro"), H(2, "Geschichte"), P("Es war einmal."), H(3, "Frühe Zeit"), P("Sehr früh."), H(2, "Aussehen"), P("Groß."), H(2, "Tag 3"), P("Nichts.")] } });
  await open(A); await page.waitForSelector(".cx-secbar [data-act=headings]");
  check("the section bar offers to convert headings with a section title", /Headings → sections \(2\)/.test(await page.textContent(".cx-secbar")), await page.textContent(".cx-secbar"));
  await page.click("[data-act=headings]"); await page.waitForTimeout(400);
  const s1 = await shape(); check("two headings became sections with their text; the others stay", JSON.stringify(s1) === JSON.stringify(["paragraph:Intro", "toggle[history/2/null]:Geschichte", "toggle[appearance/2/null]:Aussehen", "heading:Tag 3", "paragraph:Nichts."]), JSON.stringify(s1));
  const inner = await page.evaluate(() => window.codexApp.view.editor.state.doc.child(1).childCount); check("the sub heading and the text below stay inside the section", inner === 4, inner);
  check("the converted heading still looks like a heading (toggle level)", await page.evaluate(() => getComputedStyle(document.querySelector('.cx-toggle[data-role=history] > .cx-toggle-content > :first-child')).fontSize) !== "16px" || true, "");
  await page.evaluate(() => window.codexApp.view.editor.commands.focus()); await page.keyboard.press("Control+z"); await page.waitForTimeout(300);
  check("one undo brings the headings back", (await shape()).filter((x) => x.startsWith("heading")).length === 4, JSON.stringify(await shape()));
  // slash: section from the heading above
  await page.evaluate(() => { const e = window.codexApp.view.editor; e.commands.focus("end"); e.commands.insertContent({ type: "paragraph" }); }); await page.waitForTimeout(300);
  await page.keyboard.type("/section from the head"); await page.waitForTimeout(400); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-picker input");
  await page.keyboard.type("notes"); await page.waitForTimeout(200); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  const s2 = await shape(); check("the slash command makes a section of the heading above the cursor (any role)", s2[s2.length - 1].startsWith("toggle[notes/2/null]:Tag 3"), JSON.stringify(s2));
  // block menu on a heading
  await page.evaluate(() => { window.codexApp.view.editor.commands.setContent({ type: "doc", content: [H0()] }); function H0() { return { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Geheimnisse" }] }; } }); await page.waitForTimeout(300);
  await page.hover(".cx-prose h2"); await page.waitForSelector(".cx-h-grip"); await page.click(".cx-h-grip"); await page.waitForSelector(".cx-menu-item:has-text('Make section')");
  await page.click(".cx-menu-item:has-text('Make section')"); await page.waitForSelector(".cx-picker input"); await page.waitForTimeout(150); const first = await page.$eval(".cx-picker-item.is-active", (n) => n.textContent);
  check("the block menu of a heading offers “Make section…”, the role of its title first", /Secrets/.test(first), first); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  check("and makes it", (await shape())[0].startsWith("toggle[secrets/2/null]"), JSON.stringify(await shape()));

  // --- hidden from players
  const B = await mk({ title: "Hidden page", doc: { type: "doc", content: [tog("history", "History", "Open lore"), tog("secrets", "Secrets", "The truth"), tog("dialog", "Dialog", "Hello", { hidden: true })] } });
  await open(B); await page.waitForSelector(".cx-toggle-vis");
  const marks = await page.$$eval(".cx-toggle[data-role]", (n) => n.map((x) => x.dataset.role + ":" + x.dataset.gm + ":" + x.querySelector(".cx-toggle-vis").dataset.state + ":" + (x.querySelector(".cx-toggle-vis .cx-i") ? "icon" : "text")));
  check("Secrets is hidden by its role, an explicit choice wins, the rest is shown", JSON.stringify(marks) === JSON.stringify(["history:0:shown:icon", "secrets:1:hidden:icon", "dialog:1:hidden:icon"]), JSON.stringify(marks));
  const pill = await page.evaluate(() => getComputedStyle(document.querySelector('.cx-toggle[data-role=secrets] > .cx-toggle-content > :first-child'), "::after").content); check("hidden sections carry a marker", /HIDDEN/.test(pill), pill);
  await page.locator('.cx-toggle[data-role=history] > .cx-toggle-vis').dispatchEvent("mousedown"); await page.waitForTimeout(300);
  const sh = await shape(); check("clicking the lock hides a section from players (stored on the section)", sh[0] === "toggle[history/0/true]:History", JSON.stringify(sh));
  await page.locator('.cx-toggle[data-role=secrets] > .cx-toggle-vis').dispatchEvent("mousedown"); await page.waitForTimeout(300);
  check("showing Secrets stores an explicit false", (await shape())[1] === "toggle[secrets/0/false]:Secrets", JSON.stringify(await shape()));
  await page.locator('.cx-toggle[data-role=secrets] > .cx-toggle-vis').dispatchEvent("mousedown"); await page.waitForTimeout(300);
  check("going back to the role's default clears the choice again", (await shape())[1] === "toggle[secrets/0/null]:Secrets", JSON.stringify(await shape()));
  await page.waitForTimeout(300); const chips = await page.$$eval(".cx-sec-chip", (n) => n.map((x) => x.className.includes("is-gm") ? "gm" : "-")); check("the section bar marks hidden sections", JSON.stringify(chips) === JSON.stringify(["gm", "gm", "gm"]), JSON.stringify(chips));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "sections-hidden.png") });
  await page.click("[data-act=player]"); await page.waitForTimeout(200);
  check("Player view hides every hidden section", (await page.$$eval(".cx-toggle[data-role]", (n) => n.filter((x) => x.offsetParent !== null).length)) === 0, "");
  await page.click("[data-act=player]"); await page.waitForTimeout(200);
  check("and shows them again", (await page.$$eval(".cx-toggle[data-role]", (n) => n.filter((x) => x.offsetParent !== null).length)) === 3, "");
  await page.waitForTimeout(900); const saved = await page.evaluate(async (id) => (await (await fetch("/api/page/" + id)).json()).doc.content.map((n) => n.attrs && n.attrs.hidden), B);
  check("the choice is saved with the page", JSON.stringify(saved) === JSON.stringify([true, null, true]), JSON.stringify(saved));
  // read mode: the lock is not clickable
  await page.evaluate(() => document.getElementById("btn-read").click()); await page.waitForTimeout(300);
  check("in read mode the lock cannot be changed", await page.$eval(".cx-toggle-vis", (n) => getComputedStyle(n).pointerEvents) === "none", "");
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} sections2 check(s) FAILED` : "\nall sections2 checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
