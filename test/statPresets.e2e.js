/** Stat block presets in the UI: slash command inserts a preset (named like the page), the card menu replaces with a preset. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sp-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const id = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), title: "Captain Vex", kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); return pg.id; });
  await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(300); await page.keyboard.type("/preset"); await page.waitForSelector(".cx-menu-item"); await page.waitForTimeout(150); await page.keyboard.press("Enter");
  await page.waitForSelector(".cx-sbp-row"); const groups = await page.$$eval(".cx-sbp-g", (e) => e.map((x) => x.textContent));
  check("the picker lists the groups", ["Humanoids", "Beasts", "Monsters", "Undead", "Sci-fi"].every((g) => groups.includes(g)), groups.join());
  await page.fill("[data-q]", "ogre"); await page.waitForTimeout(150); check("search narrows the list", (await page.$$eval(".cx-sbp-row", (e) => e.length)) === 1);
  await page.click(".cx-sbp-row"); await page.waitForTimeout(700);
  const sb = await page.evaluate(() => { let f = null; const walk = (n) => { if (!n) return; if (n.type === "statBlock") f = n.attrs.data; (n.content || []).forEach(walk); }; walk(window.codexApp.view.editor.getJSON()); return f; });
  check("the preset is inserted into a Stats section, named like the page", sb && sb.name === "Captain Vex" && sb.cr === "2" && sb.hp === 68, JSON.stringify(sb && [sb.name, sb.cr, sb.hp]));
  check("the page has a Stats section", (await page.$$eval('.cx-toggle[data-role="stats"], [data-role="stats"]', (e) => e.length)) >= 1);
  check("no page errors", !errs.length, errs.join("|"));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all stat preset checks passed"); process.exit(failed ? 1 : 0);
})();
