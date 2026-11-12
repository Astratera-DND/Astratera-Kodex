/** Browser test of sections: detect from titles, template order, add by role, custom role, deep link, collapse/expand, role change. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping sections test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sec-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const tog = (title, body) => ({ type: "toggle", attrs: { open: true, level: 0 }, content: [{ type: "paragraph", content: [{ type: "text", text: title }] }, { type: "paragraph", content: [{ type: "text", text: body }] }] });
  const id = await page.evaluate(async (docContent) => { const pg = { id: crypto.randomUUID(), title: "Test NPC", kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [], doc: { type: "doc", content: docContent } }; window.cx.upsertMeta(await (await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) })).json()); return pg.id; },
    [{ type: "paragraph", content: [{ type: "text", text: "Intro text" }] }, tog("Geheim:", "He is a spy"), tog("Visuell", "Tall"), tog("Tag 3", "random")]);
  await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-secbar .cx-sec-detect");
  const roles = () => page.evaluate(() => { const out = []; window.codexApp.view.editor.state.doc.forEach((n) => { if (n.type.name === "toggle") out.push((n.attrs.role || "-") + ":" + n.firstChild.textContent); }); return out; });
  check("page with section-like toggles offers to detect them", /Detect 2 sections/.test(await page.textContent(".cx-secbar")));
  await page.click("[data-act=detect]"); await page.waitForTimeout(300);
  check("detect sets roles on matching toggles only", JSON.stringify(await roles()) === JSON.stringify(["secrets:Geheim:", "appearance:Visuell", "-:Tag 3"]), JSON.stringify(await roles()));
  check("section shows its role badge", (await page.$$eval(".cx-toggle[data-role] .cx-toggle-badge:not([hidden])", (n) => n.length)) === 2);
  check("GM-only role is marked", (await page.$$eval(".cx-toggle[data-gm='1']", (n) => n.length)) === 1);
  // template keeps the type's order (npc: appearance, personality, dialog, history, secrets, hooks)
  await page.click("[data-act=template]"); await page.waitForTimeout(300);
  const order = (await roles()).filter((r) => !r.startsWith("-")).map((r) => r.split(":")[0]);
  check("template adds missing sections next to their neighbours and keeps your order", JSON.stringify(order) === JSON.stringify(["secrets", "appearance", "personality", "dialog", "history", "hooks"]), JSON.stringify(order));
  check("existing sections keep their content and title", (await roles()).includes("secrets:Geheim:") && (await roles()).includes("appearance:Visuell"));
  // collapse / expand
  await page.click("[data-act=collapse]"); await page.waitForTimeout(200);
  check("collapse all closes every section", (await page.$$eval(".cx-toggle[data-role][data-open=true]", (n) => n.length)) === 0);
  // chip focuses + opens
  await page.locator(".cx-sec-chip", { hasText: "Geheim" }).click(); await page.waitForTimeout(300);
  check("clicking a section chip opens that section", (await page.$$eval(".cx-toggle[data-role=secrets][data-open=true]", (n) => n.length)) === 1);
  await page.click("[data-act=collapse]"); await page.waitForTimeout(150);
  // deep link by role id and by label
  await page.evaluate((id) => window.codexApp.openLink(id, "history"), id); await page.waitForTimeout(500);
  check("deep link ?section=history opens the history section", (await page.$$eval(".cx-toggle[data-role=history][data-open=true]", (n) => n.length)) === 1);
  await page.evaluate((id) => window.codexApp.openLink(id, "Hooks"), id); await page.waitForTimeout(500);
  check("deep link by role name (German title) works", (await page.$$eval(".cx-toggle[data-role=hooks][data-open=true]", (n) => n.length)) === 1);
  // add by picker, custom role
  await page.click("[data-act=more]"); await page.waitForSelector(".cx-picker input"); await page.keyboard.type("notiz"); await page.keyboard.press("Enter"); await page.waitForTimeout(300);
  check("'＋ Section…' adds a section from the role picker", (await roles()).some((r) => r.startsWith("notes:")), JSON.stringify(await roles()));
  await page.click("[data-act=more]"); await page.waitForSelector(".cx-picker input"); await page.keyboard.type("Clues"); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  check("typing a new name creates a custom role (saved in settings)", (await roles()).some((r) => r.startsWith("clues:")) && (await page.evaluate(() => (window.cx.settings.sectionRoles || []).some((r) => r.id === "clues"))));
  // Alt+A from the keyboard, at the cursor; the new "age" role
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("start")); await page.waitForTimeout(200); await page.keyboard.press("Alt+a"); await page.waitForSelector(".cx-picker input", { timeout: 3000 });
  check("Alt+A opens the section picker", true); await page.keyboard.type("age"); await page.keyboard.press("Enter"); await page.waitForTimeout(300);
  check("Alt+A adds the chosen section (age, titled in English)", (await roles()).some((r) => r === "age:Age"), JSON.stringify(await roles()));
  // change the role by clicking the badge
  await page.locator(".cx-toggle[data-role=appearance] .cx-toggle-badge").click(); await page.waitForSelector(".cx-picker input"); await page.keyboard.type("dialog"); await page.keyboard.press("Enter"); await page.waitForTimeout(300);
  check("clicking the badge changes the role", (await roles()).some((r) => r === "dialog:Visuell"), JSON.stringify(await roles()));
  await page.waitForTimeout(1500);
  const saved = await page.evaluate(async (id) => (await (await fetch("/api/page/" + id)).json()).doc.content.filter((n) => n.type === "toggle" && n.attrs.role).length, id);
  check("roles are saved with the page", saved >= 7, saved);
  // empty page: "Add all" gives exactly the template order
  const id2 = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), title: "Empty NPC", kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [] }; window.cx.upsertMeta(await (await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) })).json()); return pg.id; });
  await page.evaluate((i) => window.codexApp.openPage(i), id2); await page.waitForSelector(".cx-secbar [data-act=template]"); await page.click(".cx-secbar [data-act=template]"); await page.waitForTimeout(300);
  check("empty page: 'Add all' follows the NPC template", JSON.stringify((await roles()).map((r) => r.split(":")[0])) === JSON.stringify(["appearance", "personality", "dialog", "history", "secrets", "hooks"]), JSON.stringify(await roles()));
  // bulk tool
  const dry = await page.evaluate(async () => (await fetch("/api/tools/detect-sections", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).json());
  check("bulk detect dry-run reports and changes nothing", dry.applied === false && dry.sections === 0, JSON.stringify(dry));
  check("no page errors", errs.length === 0, errs.join(";"));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `${failed} FAILED` : "all passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
