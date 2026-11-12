/** Encounters in the app: sidebar category, library / collections / battle lists, battle block, collection builder with dice. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-enc-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const metaOf = (t) => page.evaluate((t) => [...window.cx.pages.values()].find((p) => p.title === t) || null, t);
  // a monster with a stat block to pick from
  await page.evaluate(async () => { const sb = window.cxApi; const P = { id: crypto.randomUUID(), title: "Cave Bear", kind: "page", parentId: null, type: "monster", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "toggle", attrs: { open: true, level: 0, role: "stats" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Stats" }] }, { type: "statBlock", attrs: { data: { v: 1, ruleset: "2024", name: "Cave Bear", size: "Large", type: "Beast", ac: 12, hp: 42, hpFormula: "5d10 + 15", cr: "2", abilities: { str: 20, dex: 10, con: 16, int: 2, wis: 13, cha: 7 }, actions: [{ name: "Claw", text: "Melee Attack Roll: +7" }] } } }, { type: "paragraph" }] }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(P) }); await window.cx.reloadPages(); });
  check("the sidebar has an Encounters category (Battle, Traveling)", (await page.$$eval(".cx-side-sec", (e) => e.map((x) => x.textContent.trim()))).includes("Encounters") && !!(await page.$('[data-nav="encounters:battle"]')) && !!(await page.$('[data-nav="encounters:library"]')) && !!(await page.$('[data-nav="encounters:collections"]')));
  // ---- library: new encounter
  await page.click('[data-nav="encounters:library"]'); await page.waitForSelector("[data-enc-new]");
  for (const name of ["Broken Caravan", "Toll Bridge", "Hungry Wolves"]) { await page.click("[data-enc-new]"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", name); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400); await page.click('[data-nav="encounters:library"]'); await page.waitForSelector("[data-enc-new]"); }
  const m1 = await metaOf("Toll Bridge"); const p1 = await get(m1.id);
  check("a new encounter is an empty page of type 'encounter' (no template sections)", p1.type === "encounter" && p1.doc.content.length === 1 && p1.doc.content[0].type === "paragraph", JSON.stringify(p1.doc.content.map((n) => n.type)));
  check("encounters are not in the Pages tree and not in the Types list", (await page.$$eval(".cx-tree .cx-node", (e) => e.map((x) => x.textContent)).then((t) => !t.join().includes("Toll Bridge"))) && !(await page.$('[data-nav="type:encounter"]')));
  check("the library lists the three encounters", (await page.textContent(".cx-typehome")).includes("Broken Caravan") && (await page.textContent(".cx-typehome")).includes("Hungry Wolves"));
  // ---- default fields (Environment, Danger, Time)
  await page.evaluate((id) => window.codexApp.openPage(id), m1.id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  const keys = await page.$$eval(".cx-meta-key", (n) => n.map((x) => x.textContent)); check("an encounter page shows Environment, Danger and Time", ["Environment", "Danger", "Time"].every((k) => keys.includes(k)), keys.join());
  await page.click('[data-ef="Environment"][data-eo="Road"]'); await page.click('[data-ef="Environment"][data-eo="Forest"]'); await page.click('[data-ef="Danger"][data-eo="Hard"]'); await page.click('[data-ef="Danger"][data-eo="Easy"]'); await page.waitForTimeout(900);
  const ep = await get(m1.id); const pv = (n) => (ep.props.find((x) => x.name === n) || {}).value;
  check("Environment takes several values, Danger only one", JSON.stringify(pv("Environment")) === '["Road","Forest"]' && pv("Danger") === "Easy", JSON.stringify(ep.props));
  check("the page is still empty (no sections)", ep.doc.content.length === 1, "");
  await page.click('[data-nav="encounters:library"]'); await page.waitForSelector(".cx-typehome"); await page.click('.cx-typehome [data-view="table"]'); await page.waitForTimeout(300);
  check("the library table has the fields as columns", /Environment/.test(await page.textContent(".cx-db-table thead")) && /Road, Forest/.test(await page.textContent(".cx-db-table")), (await page.textContent(".cx-db-table thead")));
  await page.click('.cx-typehome [data-dd]:has-text("Group")').catch(() => {});
  const grp = await page.$$eval(".cx-dd-row", (n) => n.map((x) => x.textContent.trim())); check("the library can be grouped by Environment", grp.includes("Environment"), grp.join());
  await page.keyboard.press("Escape"); await page.mouse.click(5, 5);
  // ---- collection
  await page.click('[data-nav="encounters:collections"]'); await page.waitForSelector("[data-enc-new]"); await page.click("[data-enc-new]"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Road to Karthy"); await page.keyboard.press("Enter");
  await page.waitForSelector(".cx-encset"); await page.waitForTimeout(400);
  check("a new collection shows the builder with no die yet", (await page.textContent(".cx-encset")).includes("0 encounters"));
  await page.click('.cx-encset [data-a="add"]'); await page.waitForSelector(".cx-es-opt"); check("the library picker lists the encounters", (await page.$$eval(".cx-es-opt", (e) => e.length)) === 3);
  await page.fill("[data-q]", "wolves"); await page.waitForTimeout(150); check("the picker searches", (await page.$$eval(".cx-es-opt", (e) => e.length)) === 1); await page.fill("[data-q]", "");
  check("the picker filters by field values (Environment: Forest finds the one encounter that has it)", (await page.$$("[data-fn]")).length >= 3, ""); await page.click('[data-fn="Environment"][data-fv="Forest"]'); await page.waitForTimeout(150); check("…", (await page.$$eval(".cx-es-opt", (e) => e.length)) === 1, ""); await page.click('[data-fn="Environment"][data-fv="Forest"]'); await page.waitForTimeout(150);
  await page.waitForTimeout(100); for (const c of await page.$$(".cx-es-opt input")) await c.check(); await page.click("[data-ok]"); await page.waitForTimeout(500);
  const dieText = await page.textContent(".cx-es-head"); check("three encounters -> d6 (1–2, 3–4, 5–6)", dieText.includes("d6") && dieText.includes("3 encounters"), dieText);
  const idx = await page.$$eval(".cx-es-idx", (e) => e.map((x) => x.textContent)); check("rows show their roll ranges", idx.join() === "1–2,3–4,5–6", idx.join());
  const titles = () => page.$$eval(".cx-es-title", (e) => e.map((x) => x.textContent.replace(/^\S+\s/, "")));
  const first = (await titles())[0]; await page.click('.cx-es-row[data-i="0"] [data-a="down"]'); await page.waitForTimeout(300); check("↓ reorders", (await titles())[1] === first, (await titles()).join());
  await page.click('.cx-es-row[data-i="2"] [data-a="rm"]'); await page.waitForTimeout(300); check("removing one changes the die to d4", (await page.textContent(".cx-es-head")).includes("d4") && (await page.$$eval(".cx-es-idx", (e) => e.map((x) => x.textContent))).join() === "1–2,3–4");
  await page.click('.cx-encset [data-a="new"]'); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Ghost Lights"); await page.keyboard.press("Enter"); await page.waitForTimeout(700);
  check("'New encounter' inside the builder creates it in the library and adds it", (await titles()).some((t) => t.includes("Ghost Lights")) && (await page.textContent(".cx-es-head")).includes("3 encounters"));
  await page.click('.cx-encset [data-a="roll"]'); await page.waitForTimeout(200); check("Roll highlights one row", (await page.$$(".cx-es-row.is-hit")).length === 1 && /Rolled \d+ → #\d/.test(await page.textContent(".cx-es-head")));
  const colId = (await metaOf("Road to Karthy")).id; const colMeta = await page.evaluate((id) => window.cx.pages.get(id), colId);
  await page.waitForTimeout(900); const saved = await get(colId); check("the collection saves its ids in order", saved.doc.content[0].attrs.data.ids.length === 3);
  // ---- route of the collection
  const KARTHY = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "city", title: "Karthy", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); return pg.id; });
  await page.evaluate((id) => window.codexApp.openPage(id), colId); await page.waitForSelector(".cx-encset .cx-rt"); await page.waitForTimeout(300);
  check("a collection shows an empty route with Start… and End…", (await page.textContent(".cx-rt")).includes("Start…") && (await page.textContent(".cx-rt")).includes("End…"), await page.textContent(".cx-rt"));
  await page.click('.cx-rt [data-stop="from"]'); await page.click('.cx-at-menu .cx-menu-item:has-text("Choose a place page")'); await page.waitForSelector(".cx-picker-list > *"); await page.click('.cx-picker-list > *:has-text("Karthy")'); await page.waitForTimeout(400);
  await page.click('.cx-rt [data-stop="to"]'); await page.click('.cx-at-menu .cx-menu-item:has-text("Type a name")'); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Dura Harbour"); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  await page.fill("[data-rt-note]", "3 days, marshy"); await page.press("[data-rt-note]", "Tab"); await page.waitForTimeout(300);
  check("the route shows start → end", /Karthy/.test(await page.textContent(".cx-rt")) && /Dura Harbour/.test(await page.textContent(".cx-rt")), await page.textContent(".cx-rt"));
  await page.click('.cx-rt [data-rt="via"]'); await page.click('.cx-at-menu .cx-menu-item:has-text("Type a name")'); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Old Mill"); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  check("a stop between start and end can be added", (await page.$$eval(".cx-rt-stop .cx-rt-name", (n) => n.map((x) => x.textContent))).join() === "Karthy,Old Mill,Dura Harbour");
  await page.waitForTimeout(1000); const sv = await get(colId); const rtd = sv.doc.content[0].attrs.data.route;
  check("the route is saved in the block", rtd && rtd.from.pageId === KARTHY && rtd.to.text === "Dura Harbour" && rtd.via[0].text === "Old Mill" && rtd.note === "3 days, marshy", JSON.stringify(rtd));
  check("the start place is linked to the collection (found on that place)", sv.relations.some((r) => r.name === "Route" && r.id === KARTHY), JSON.stringify(sv.relations));
  await page.click('.cx-rt [data-rt="swap"]'); await page.waitForTimeout(300); check("⇄ swaps start and end", (await page.$$eval(".cx-rt-stop .cx-rt-name", (n) => n.map((x) => x.textContent))).join() === "Dura Harbour,Old Mill,Karthy");
  await page.click('.cx-rt [data-rt="swap"]'); await page.waitForTimeout(300);
  await page.click('[data-nav="encounters:collections"]'); await page.waitForSelector(".cx-typehome"); await page.click('.cx-typehome [data-view="table"]'); await page.waitForTimeout(400);
  check("the collections table has a Route column", (await page.textContent(".cx-typehome")).includes("Karthy → Old Mill → Dura Harbour"), (await page.textContent(".cx-typehome")).slice(0, 300));
  // ---- export of the collection
  await page.evaluate((id) => window.codexApp.openPage(id), colId); await page.waitForSelector('[data-place="export"]'); await page.click('[data-place="export"]'); await page.waitForSelector(".cx-exp-row");
  const rowsTxt = await page.$$eval(".cx-exp-row", (e) => e.map((x) => x.textContent)); check("the export dialog lists the collection's encounters with their index", rowsTxt.length === 3 && rowsTxt.some((t) => t.includes("encounter #1")) && rowsTxt.some((t) => t.includes("encounter #3")), rowsTxt.join(" | "));
  check("the export dialog says what it exports", (await page.textContent(".cx-exp")).includes("3 encounters"), (await page.textContent(".cx-exp")).slice(0, 200));
  await page.click(".cx-exp [data-x]"); await page.waitForTimeout(200);
  // ---- battle
  await page.click('[data-nav="encounters:battle"]'); await page.waitForSelector("[data-enc-new]"); await page.click("[data-enc-new]"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Ambush at the bridge"); await page.keyboard.press("Enter");
  await page.waitForSelector(".cx-battle"); await page.waitForTimeout(400);
  await page.click('.cx-battle [data-a="add"]'); await page.click('.cx-menu-item:has-text("From a monster")'); await page.waitForSelector(".cx-picker-list > *"); await page.click('.cx-picker-list > *:has-text("Cave Bear")'); await page.waitForTimeout(500);
  check("a creature from a monster page is added with its stat block numbers", (await page.textContent(".cx-bt-meta")).includes("CR 2") && (await page.textContent(".cx-bt-meta")).includes("HP 42"), await page.textContent(".cx-battle"));
  await page.click('.cx-battle [data-a="inc"]'); await page.waitForTimeout(300); check("+ makes it two bears (900 XP)", (await page.textContent(".cx-bt-xp")).includes("900"));
  await page.click('.cx-battle [data-a="add"]'); await page.click('.cx-menu-item:has-text("From a preset")'); await page.waitForSelector(".cx-sbp-row"); await page.fill("[data-q]", "wolf"); await page.click(".cx-sbp-row"); await page.waitForTimeout(500);
  const tot = await page.textContent(".cx-bt-total"); check("preset wolf is added; total XP 950, a difficulty tier shown", /950 XP/.test(tot) && /(Low|Moderate|High|Over budget)/.test(tot), tot);
  await page.click(".cx-bt-fold"); await page.waitForSelector(".cx-bt-card"); check("the stat block card can be unfolded", (await page.textContent(".cx-bt-card")).includes("Cave Bear"));
  await page.fill('.cx-battle [data-p="level"]', "5"); await page.press('.cx-battle [data-p="level"]', "Tab"); await page.waitForTimeout(300); check("party level changes the budget/difficulty", /Low/.test(await page.textContent(".cx-bt-total")), await page.textContent(".cx-bt-total"));
  await page.waitForTimeout(900); const bm = await metaOf("Ambush at the bridge"); const bp = await get(bm.id); check("the battle saves creatures + party", bp.doc.content[0].attrs.data.creatures.length === 2 && bp.doc.content[0].attrs.data.party.level === 5);
  await page.evaluate(() => window.cx.reloadPages()); const bmeta = await metaOf("Ambush at the bridge"); check("the index knows creatures and XP of the battle (list columns)", bmeta.battle && bmeta.battle.creatures === 3 && bmeta.battle.xp === 950, JSON.stringify(bmeta.battle));
  await page.click('[data-nav="encounters:battle"]'); await page.waitForSelector("[data-enc-new]"); check("the battle list shows the summary", (await page.textContent(".cx-typehome")).includes("Ambush at the bridge"));
  // ---- imported bestiary pages (stats only in properties) can be added too
  const GN = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), title: "Notion Gnoll", kind: "page", parentId: null, type: "monster", tags: [], props: [{ name: "AC", type: "number", value: 15 }, { name: "HP", type: "number", value: 22 }, { name: "CR", type: "select", value: "1" }], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); return pg.id; });
  await page.evaluate((id) => window.codexApp.openPage(id), bmeta.id); await page.waitForSelector(".cx-battle"); await page.waitForTimeout(400);
  const before = (await page.$$(".cx-bt-item")).length;
  await page.click('.cx-battle [data-a="add"]'); await page.click('.cx-menu-item:has-text("From a monster")'); await page.waitForSelector(".cx-picker-list > *"); check("the picker lists a monster page that only has AC / HP / CR properties", (await page.textContent(".cx-picker-list")).includes("Notion Gnoll"));
  await page.click('.cx-picker-list > *:has-text("Notion Gnoll")'); await page.waitForTimeout(500);
  check("it is added with its numbers (CR 1 · AC 15 · HP 22)", (await page.$$(".cx-bt-item")).length === before + 1 && /AC 15/.test(await page.textContent(".cx-battle")) && /HP 22/.test(await page.textContent(".cx-battle")), await page.textContent(".cx-battle"));
  // ---- battle run mode
  await page.evaluate((id) => window.codexApp.openPage(id), bmeta.id); await page.waitForSelector(".cx-battle"); await page.waitForTimeout(500);
  await page.click('.cx-battle [data-a="run"]'); await page.waitForSelector(".cx-bt-run-row");
  const nrows = await page.$$eval(".cx-bt-run-row", (e) => e.length); check("Run battle expands creatures (2 bears + 1 wolf, or per count) into initiative rows", nrows >= 3, String(nrows));
  check("round 1, first row is the active turn", (await page.textContent(".cx-bt-round")).includes("Round 1") && !!(await page.$(".cx-bt-run-row.is-turn")));
  const inits = await page.$$eval('.cx-bt-run-row [data-a="init"]', (e) => e.map((x) => Number(x.value))); check("rows are ordered by initiative", inits.every((v, i) => i === 0 || inits[i - 1] >= v), inits.join());
  const hp0 = Number(await page.inputValue('.cx-bt-run-row:nth-child(2) [data-a="hp"]')); await page.fill('.cx-bt-run-row:nth-child(2) [data-a="amt"]', "10"); await page.press('.cx-bt-run-row:nth-child(2) [data-a="amt"]', "Enter"); await page.waitForTimeout(300);
  check("typing damage + Enter lowers HP", Number(await page.inputValue('.cx-bt-run-row:nth-child(2) [data-a="hp"]')) === Math.max(0, hp0 - 10));
  await page.click('.cx-bt-run-row:nth-child(2) [data-a="cond"]'); await page.click('.cx-menu-item:has-text("Prone")'); await page.waitForTimeout(300); check("a condition chip is added", (await page.textContent(".cx-bt-run-row:nth-child(2) .cx-bt-conds")).includes("Prone"));
  await page.click('.cx-battle [data-a="next"]'); await page.waitForTimeout(300); check("Next turn moves the marker", !!(await page.$(".cx-bt-run-row:nth-child(2).is-turn")), await page.$$eval(".cx-bt-run-row", (e) => e.map((x) => x.className + "/" + (x.querySelector("[data-a=hp]") || {}).value).join(" ; ")));
  await page.click('.cx-bt-run-row:nth-child(2) [data-a="card"]'); check("the stat block opens inside the fight", !!(await page.$(".cx-bt-run-row:nth-child(2) .cx-bt-runcard .cx-statblock")));
  await page.waitForTimeout(900); const rp = await get(bm.id); check("the fight is saved with the page (survives reload)", !!(rp.doc.content[0].attrs.data.run && rp.doc.content[0].attrs.data.run.combatants.length === nrows));
  await page.click("#btn-read"); await page.waitForTimeout(300); const t1 = await page.$$eval(".cx-bt-run-row", (e) => e.findIndex((x) => x.classList.contains("is-turn"))); await page.click('.cx-battle [data-a="next"]'); await page.waitForTimeout(400);
  const t2 = await page.$$eval(".cx-bt-run-row", (e) => e.findIndex((x) => x.classList.contains("is-turn"))); check("the fight can be run in read mode", t2 !== t1, t1 + ">" + t2); await page.click("#btn-read"); await page.waitForTimeout(300);
  await page.click('.cx-battle [data-a="end"]'); await page.click(".cx-modal [data-act=ok]"); await page.waitForSelector('.cx-battle [data-a="run"]'); check("End battle returns to the creature list", !!(await page.$(".cx-bt-list")));
  // ---- battle card inside a travel encounter
  const tm = await metaOf("Toll Bridge"); await page.evaluate((id) => window.codexApp.openPage(id), tm.id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(500); await page.keyboard.type("/battle card"); await page.waitForTimeout(600); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Bridge fight"); await page.keyboard.press("Enter");
  await page.waitForSelector('.cx-pcard .cx-battle'); check("a battle card inside a travel encounter shows the battle editor", true);
  check("no page errors", !errs.length, errs.join("|"));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all encounter checks passed"); process.exit(failed ? 1 : 0);
})();
