/** Ideas and to-dos can belong to a whole type ("Monster"), not only to one page. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { seed } = require("../scripts/demo-workspace");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-typeatt-")); const { pages } = seed(dir);
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(600);
  await page.evaluate(() => window.codexApp.openPage("type:npc")); await page.waitForSelector(".cx-typehome"); await page.waitForTimeout(500);

  // ---- ideas: the panel on a type overview
  await page.click("#btn-ideas"); await page.waitForSelector(".cx-ideas-panel"); await page.waitForTimeout(300);
  check("the panel's tab says 'This type'", /This type/.test(await page.textContent(".cx-ideas-panel .cx-idea-tools")), await page.textContent(".cx-ideas-panel .cx-idea-tools"));
  await page.click(".cx-ideas-panel .cx-idea-addbox .ProseMirror"); await page.keyboard.type("Every NPC needs one thing they are afraid of"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(700);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "ideas.json"), "utf8")).find((i) => i.text.includes("afraid of"));
  check("the idea is stored on the type", saved && saved.pageId === "type:npc", JSON.stringify(saved));
  check("it shows in the panel and the badge counts it", (await page.$$(".cx-ideas-panel .cx-idea-list .cx-idea")).length === 1 && (await page.textContent("#btn-ideas .cx-badge")) === "1", await page.textContent("#btn-ideas .cx-badge"));
  await page.evaluate((id) => window.codexApp.openPage(id), pages.mara.id); await page.waitForTimeout(500);
  const onMara = await page.$$eval(".cx-ideas-panel .cx-idea-list .cx-idea .cx-idea-ed", (n) => n.map((x) => x.textContent.trim())); check("a normal NPC page does not show it", !onMara.some((t) => /afraid of/.test(t)), onMara.join("|"));
  await page.evaluate(() => window.codexApp.openPage("type:monster")); await page.waitForTimeout(500);
  check("another type does not show it", (await page.$$(".cx-ideas-panel .cx-idea-list .cx-idea")).length === 0, "");

  // ---- the Ideas page names the type, and the picker offers types
  await page.click('[data-nav="ideas"]'); await page.waitForSelector(".cx-home.cx-ideas .cx-idea"); await page.waitForTimeout(300);
  check("the Ideas page groups it under the type", /NPC\s*\(type\)/.test(await page.textContent(".cx-home.cx-ideas .cx-idea-grouphead >> nth=-1").catch(() => "")) || /NPC\s*\(type\)/.test(await page.textContent(".cx-home.cx-ideas")), "");
  await page.click(".cx-idea-target"); await page.waitForSelector(".cx-picker input"); await page.keyboard.type("monst"); await page.waitForTimeout(300);
  check("the page picker offers the type Monster", /Type · all Monster/.test(await page.textContent(".cx-picker-list")), await page.textContent(".cx-picker-list"));
  await page.keyboard.press("Enter"); await page.waitForTimeout(300);
  check("the target button names the type", /Monster/.test(await page.textContent(".cx-idea-target")), await page.textContent(".cx-idea-target"));
  const sg = await page.$$eval("[data-sg-tag]", (n) => n.map((x) => x.dataset.sgTag));
  check("an idea on the type Monster suggests the tag Monster", sg.includes("Monster"), sg.join("|"));

  // ---- to-dos: add one for the type, see it on the overview, link via the menu
  await page.evaluate(() => window.codexApp.openPage("type:monster")); await page.waitForSelector(".cx-typehome"); await page.waitForTimeout(500);
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "items", value: { id: "tt1", list: "inbox", text: "Statblocks for all drones ⟦type:monster⟧", type: "task" } }])); await page.waitForTimeout(900);
  await page.evaluate(() => window.cx.refreshTodos()); await page.waitForTimeout(400);
  const strip = await page.textContent(".cx-typehome .cx-pgtodo").catch(() => "");
  check("the type overview lists the to-do that links it", /Statblocks for all drones/.test(strip) && /To-do for this type/.test(strip), strip);
  check("the link is drawn as the type's name, not a dead link", /@Monster/.test(strip) && (await page.$$(".cx-typehome .cx-pgtodo .cx-td-link.is-dead")).length === 0, strip);
  await page.click('.cx-typehome .cx-pgtodo [data-add]'); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Collect monster art"); await page.keyboard.press("Enter"); await page.waitForTimeout(900);
  await page.evaluate(() => window.cx.refreshTodos()); await page.waitForTimeout(300);
  check("＋ Add creates a to-do linked to the type", (await page.evaluate(() => window.cx.todos.items.some((i) => /Collect monster art/.test(i.text) && (i.pages || []).includes("type:monster")))), "");
  // Alt+T style: a to-do captured while the type overview is open links it
  await page.keyboard.press("Alt+t"); await page.waitForSelector(".cx-tcap"); await page.waitForTimeout(300);
  check("quick to-do offers to link the type", /Monster/.test(await page.textContent(".cx-tcap-link")), await page.textContent(".cx-tcap-link").catch(() => ""));
  await page.keyboard.press("Escape"); await page.waitForTimeout(200);

  // ---- idea -> to-do keeps the type link and the chip is clickable
  const iid = await page.evaluate(async () => (await window.cx.addIdea("Give every drone a serial number", "type:monster", "idea", null, "")).id); await page.waitForTimeout(500);
  await page.click('[data-nav="ideas"]'); await page.waitForSelector(".cx-home.cx-ideas .cx-idea"); await page.waitForTimeout(300);
  await page.hover(`.cx-home.cx-ideas .cx-idea[data-id="${iid}"]`); await page.click(`.cx-home.cx-ideas .cx-idea[data-id="${iid}"] [data-a=todo]`); await page.click(".cx-menu-item >> text=In the to-do Inbox"); await page.waitForTimeout(900);
  await page.evaluate(() => window.cx.refreshTodos()); await page.waitForTimeout(300);
  check("idea → to-do links the type", await page.evaluate(() => window.cx.todos.items.some((i) => /serial number/.test(i.text) && (i.pages || []).includes("type:monster"))), "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
