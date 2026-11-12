/** "New page" in every type view (header button + table row), "+" next to the types in the sidebar, Synced blocks under NPC names. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-typenew-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  await mk({ title: "Zoran", type: "npc" }); await mk({ title: "Guild of Ash", type: "faction" }); await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate(() => window.codexApp.openPage("home")); await page.waitForTimeout(400);
  const order = await page.$$eval("#sidebar [data-nav]", (n) => n.map((x) => x.dataset.nav));
  check("Synced blocks sits right below NPC names", order.indexOf("synced") === order.indexOf("names") + 1 && order.indexOf("synced") < order.indexOf("encounters:battle"), order.join());
  check("…and no longer in the footer", !(await page.$(".cx-side-foot [data-nav=synced]")), "");
  // type view: header button
  await page.click('[data-nav="type:npc"]'); await page.waitForSelector(".cx-typehome");
  check("a type page has a 'New npc' button", (await page.textContent(".cx-type-head")).includes("New npc"), await page.textContent(".cx-type-head"));
  await page.click("[data-type-new]"); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  const made = await page.evaluate(() => [...window.cx.pages.values()].filter((p) => p.type === "npc").length); check("it creates a page of that type and opens it", made === 2 && (await page.$(".cx-title, .cx-page-title, [data-title], h1")) !== null, made + "");
  const grp = await page.evaluate(() => { const g = [...window.cx.pages.values()].filter((p) => p.typeGroup === "npc"); const npcs = [...window.cx.pages.values()].filter((p) => p.type === "npc"); return { groups: g.length, title: g[0] && g[0].title, inGroup: npcs.filter((n) => g[0] && n.parentId === g[0].id).length, loose: npcs.filter((n) => !n.parentId).map((n) => n.title) }; });
  check("a new NPC lands in an automatic group page 'NPCs' (the old one stays where it was)", grp.groups === 1 && grp.title === "NPCs" && grp.inGroup === 1 && grp.loose.includes("Zoran"), JSON.stringify(grp));
  check("the group is collapsed in the sidebar", (await page.$$eval(".cx-tree .cx-node-title", (n) => n.map((x) => x.textContent))).includes("NPCs") && !(await page.$$eval(".cx-tree .cx-node-title", (n) => n.map((x) => x.textContent))).includes("Untitled"), (await page.$$eval(".cx-tree .cx-node-title", (n) => n.map((x) => x.textContent))).join());
  await page.click('[data-nav="type:npc"]'); await page.waitForSelector("[data-type-new]"); await page.click("[data-type-new]"); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  check("the next NPC goes into the same group", (await page.evaluate(() => [...window.cx.pages.values()].filter((p) => p.typeGroup === "npc").length)) === 1 && (await page.evaluate(() => { const g = [...window.cx.pages.values()].find((p) => p.typeGroup === "npc"); return [...window.cx.pages.values()].filter((p) => p.parentId === g.id).length; })) === 2, "");
  // table view has a new row
  await page.click('[data-nav="type:faction"]'); await page.waitForSelector(".cx-typehome"); await page.click('.cx-typehome [data-view="table"]'); await page.waitForTimeout(300);
  check("the button is there in table view too", !!(await page.$("[data-type-new]")), "");
  // sidebar +
  await page.hover('[data-nav="type:faction"]'); await page.click('[data-type-add="faction"]'); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  check("the + next to a type in the sidebar creates one", (await page.evaluate(() => [...window.cx.pages.values()].filter((p) => p.type === "faction").length)) === 2, "");
  // + in the Types heading: pick any type, also ones without pages yet
  await page.click("[data-type-menu]"); await page.waitForSelector(".cx-at-menu"); const items = await page.$$eval(".cx-at-menu .cx-menu-title", (n) => n.map((x) => x.textContent));
  check("the heading's + lists all types (also those without pages) but not the encounter types", items.includes("Monster") && items.includes("Planet") && !items.includes("Battle") && !items.includes("Encounter"), items.join());
  await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Monster" }).click(); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  check("…and creates a page of the chosen type", (await page.evaluate(() => [...window.cx.pages.values()].filter((p) => p.type === "monster").length)) === 1, "");
  // encounters keep their own button
  await page.click('[data-nav="encounters:library"]'); await page.waitForSelector("[data-enc-new]");
  check("the encounter views still have exactly one new-button", (await page.$$("[data-enc-new]")).length === 1 && !(await page.$("[data-type-new]")), "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  if (failed) { console.log("\n" + failed + " type-new check(s) FAILED"); process.exit(1); }
  console.log("\nall type-new checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
