/**
 * Makes the pictures of the README (docs/img/*.png) from a made-up demo campaign (scripts/demo-workspace.js).
 *   npm i -D playwright && npx playwright install chromium     (once)
 *   node scripts/build.js && node scripts/screenshots.js [only-this-picture]
 */
const path = require("path"), os = require("os"), fs = require("fs");
const { chromium } = require("playwright");
const { createServer } = require("../src/server");
const { seed } = require("./demo-workspace");

const OUT = path.join(__dirname, "..", "docs", "img"); fs.mkdirSync(OUT, { recursive: true });
const only = process.argv[2] || null;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kodex-demo-")); const { pages } = seed(dir);
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1360, height: 820 }, deviceScaleFactor: 1 }); const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(900);
  const wait = (ms = 500) => page.waitForTimeout(ms);
  const go = async (nav) => { await page.click(`[data-nav="${nav}"]`); await wait(700); };
  const open = async (key) => { await page.evaluate((id) => window.codexApp.openPage(id), pages[key].id); await wait(800); };
  const shot = async (name, clip = null) => { if (only && only !== name) return; await page.screenshot({ path: path.join(OUT, name + ".png"), ...(clip ? { clip } : {}) }); console.log("  " + name); };
  const clipOf = async (sel, pad = 0) => { const r = await (await page.$(sel)).boundingBox(); return { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.width + 2 * pad, height: r.height + 2 * pad }; };
  const closeAll = async () => { for (let i = 0; i < 6 && (await page.$(".cx-modal-wrap, .cx-cap-wrap, .cx-search-wrap")); i++) { await page.keyboard.press("Escape"); await wait(250); } await wait(200); };

  // 1 the home screen
  await shot("01-home");
  // 2 a page with sections (an NPC) + a stat block
  await open("mara"); await shot("02-npc-page");
  const vex = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), title: "Dock Foreman Brask", kind: "page", parentId: null, type: "monster", icon: ":cpu:", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); return pg.id; });
  await page.evaluate((id) => window.codexApp.openPage(id), vex); await page.waitForSelector(".cx-prose"); await wait(500);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await wait(300); await page.keyboard.type("/preset"); await page.waitForSelector(".cx-menu-item"); await wait(150); await page.keyboard.press("Enter");
  await page.waitForSelector(".cx-sbp-row"); await page.fill("[data-q]", "cyborg"); await wait(150); await page.click(".cx-sbp-row"); await wait(900); await page.keyboard.press("Escape"); await shot("03-stat-block");
  // 4 the page of a place
  await open("city"); await shot("04-place-page");
  // 5 atlas (map)
  await go("atlas"); await page.click('.cx-at-tree >> text="Cassiopeia Drift"').catch(() => page.click('text="Cassiopeia Drift"').catch(() => {})); await wait(500); await page.click('text="Map"').catch(() => {}); await wait(600); await page.click('text="Arrange all"').catch(() => {}); await wait(3300); await shot("05-atlas");
  // 6 timeline
  await go("timeline"); await page.click('text="Universe history"').catch(() => {}); await wait(600); await shot("06-timeline");
  // 7 ideas / names / dc checks
  await go("ideas"); await shot("07-ideas");
  await go("names"); await shot("08-names");
  await go("dcchecks"); await shot("09-dc-checks");
  // 10 to-do list of the next session
  await go("todo"); await page.click('.cx-td-rl[data-sel="l_prep"]'); await wait(600); await shot("10-todo-session");
  await page.click('.cx-td-rl[data-sel="kinds"]'); await wait(600); await shot("11-todo-by-kind");
  // 12 quick to-do (typed, before choosing the place) and 13 the place search
  await page.keyboard.press("Alt+t"); await page.waitForSelector(".cx-tcap .ProseMirror"); await page.keyboard.type("Ask Orlo about the crane !!"); await wait(300); await shot("12-quick-todo");
  await page.keyboard.press("Enter"); await wait(400); await shot("13-quick-todo-where"); await closeAll();
  // 14 pinned note
  await page.evaluate(() => window.cx.todoPin.pin("l_notes", null)); await wait(3200); await page.keyboard.press("Alt+p"); await wait(500); await shot("14-pinned-note");
  await page.keyboard.press("Alt+p"); await wait(200);
  // 15 icon picker
  await open("mara"); await page.hover(".cx-icon-row"); await page.click(".cx-pageicon"); await page.waitForSelector(".cx-ipk"); await wait(400); await shot("15-icon-picker"); await closeAll();
  // 16 search
  await page.keyboard.press("Control+k"); await page.waitForSelector(".cx-search-input"); await page.keyboard.type("mara"); await wait(500); await shot("16-search"); await closeAll();
  // 17 battle
  await go("encounters:battle"); await page.click("[data-enc-new]"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Ambush on the docks"); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-battle"); await wait(400);
  await page.click('.cx-battle [data-a="add"]'); await page.click('.cx-menu-item:has-text("From a preset")'); await page.waitForSelector(".cx-sbp-row"); await page.fill("[data-q]", "drone"); await wait(150); await page.click(".cx-sbp-row"); await wait(500);
  await page.click('.cx-battle [data-a="inc"]'); await page.click('.cx-battle [data-a="inc"]'); await wait(300); await page.click('.cx-battle [data-a="add"]'); await page.click('.cx-menu-item:has-text("From a preset")'); await page.waitForSelector(".cx-sbp-row"); await page.fill("[data-q]", "cyborg"); await wait(150); await page.click(".cx-sbp-row"); await wait(600);
  await shot("17-battle");

  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log("done → " + OUT);
})().catch((e) => { console.error(e); process.exit(1); });
