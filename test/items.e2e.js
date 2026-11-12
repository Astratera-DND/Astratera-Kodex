/** Item cards: an item written into a place / NPC page; export makes it a section / dialogue topic of that page, never an entity. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping item card test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-items-e2e-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const metaOf = (t) => page.evaluate((t) => [...window.cx.pages.values()].find((p) => p.title === t) || null, t);
  const slash = async (cmd, name) => { await page.waitForTimeout(500); await page.keyboard.type("/" + cmd); await page.waitForFunction(() => [...document.querySelectorAll(".cx-menu-item")].some((e) => e.offsetParent)); await page.waitForTimeout(450); await page.keyboard.press("Enter"); if (name) { await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", name); await page.keyboard.press("Enter"); } await page.waitForTimeout(900); };
  const GATE = await mk({ title: "Gate", type: "city" }); await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage(id), GATE); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await slash("item card", "Brass Lamp");
  const lamp = await metaOf("Brass Lamp"); const lp = lamp && await get(lamp.id);
  check("an item card creates an Item page, located on this place, card open for writing", lp && lp.type === "item" && lp.relations.some((r) => r.id === GATE) && (await page.$$eval('.cx-pcard[data-mode="full"]', (n) => n.length)) === 1, JSON.stringify(lp && [lp.type, lp.relations]));
  await page.evaluate(() => document.querySelector(".cx-pcard .cx-pc-body .ProseMirror").editor.commands.focus("end")); await page.waitForTimeout(400); await page.keyboard.type("Glows faintly."); await page.keyboard.press("Shift+Enter"); await page.keyboard.type("Warm to the touch."); await page.waitForTimeout(1500);
  // an NPC with an item inside its own card
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.keyboard.press("Enter"); await slash("npc card", "Doctor");
  const doc = await metaOf("Doctor"); await page.evaluate((id) => document.querySelector('.cx-pcard[data-pid="' + id + '"] .cx-pc-body .ProseMirror').editor.commands.focus("end"), doc.id); await page.waitForTimeout(200);
  await slash("item card", "Scalpel"); const sc = await metaOf("Scalpel"); const sp = await get(sc.id);
  check("an item made inside an NPC card belongs to the NPC (no place relation)", sp.type === "item" && !sp.relations.length, JSON.stringify(sp.relations));
  await page.evaluate((id) => document.querySelector('.cx-pcard[data-pid="' + id + '"] .cx-pc-body .ProseMirror').editor.commands.focus("end"), sc.id); await page.waitForTimeout(400); await page.keyboard.type("Very sharp."); await page.waitForTimeout(1500);
  const pkg = await page.evaluate(async (id) => (await fetch("/api/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, format: "json", options: { types: ["*"] } }) })).json(), GATE);
  const E = (n) => pkg.entities.find((x) => x.name === n);
  check("no entity for any item", !pkg.entities.some((e) => e.name === "Brass Lamp" || e.name === "Scalpel" || e.kind === "item"), JSON.stringify(pkg.entities.map((e) => e.name)));
  const g = E("Gate").targets["beat:i_brass-lamp"]; check("the place gets a section (beat) titled with the item, line break kept", g && g.title === "Brass Lamp" && g.markdown === "Glows faintly.  \nWarm to the touch.", JSON.stringify(g));
  const d = E("Doctor").targets["topic:i_scalpel"]; check("the NPC gets a dialogue topic", d && d.title === "Scalpel" && d.markdown === "Very sharp.", JSON.stringify(d));
  // the dialog
  await page.evaluate((id) => window.codexApp.openPage(id), GATE); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  await page.click('[data-place="export"]'); await page.waitForSelector(".cx-exp .cx-exp-row");
  const head = await page.textContent(".cx-exp"); check("the export dialog lists them as written into their page", /2 items written into their page/.test(head) && /item → section of Gate/.test(head) && /item → dialogue topic of Doctor/.test(head), head.slice(0, 500));
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} item card check(s) FAILED` : "\nall item card checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
