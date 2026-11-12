/** Settings are saved as changes (patch), so a second window with an old copy cannot undo them; category views survive a reload. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-ss-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const A = await ctx.newPage(), B = await ctx.newPage(); const errs = []; A.on("pageerror", (e) => errs.push(e.message));
  for (const p of [A, B]) { await p.goto(`http://127.0.0.1:${port}/?token=t`); await p.waitForSelector(".cx-home"); }
  await A.evaluate(async () => { await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: crypto.randomUUID(), title: "Guild", kind: "page", parentId: null, type: "faction", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }) }); await window.cx.reloadPages(); });
  const saved = () => A.evaluate(async () => (await (await fetch("/api/workspace")).json()).settings);
  await A.evaluate(() => window.codexApp.openPage("type:faction")); await A.waitForSelector("[data-view=table]"); await A.click("[data-view=table]"); await A.waitForTimeout(700);
  // window B still has the OLD settings and now saves something unrelated
  await B.evaluate(async () => { window.cx.settings.tagColors = { ...(window.cx.settings.tagColors || {}), x: "red" }; await window.cxApi.saveSettings(window.cx.settings); });
  const s = await saved(); check("a stale window does not overwrite the category view", s.typeViews && s.typeViews.faction && s.typeViews.faction.view === "table", JSON.stringify(s.typeViews));
  check("…and its own change is saved", s.tagColors && s.tagColors.x === "red");
  await A.reload(); await A.waitForSelector(".cx-home"); await A.evaluate(() => window.codexApp.openPage("type:faction")); await A.waitForTimeout(500);
  check("Faction reopens as a table", JSON.stringify(await A.$$eval("[data-view].is-on", (e) => e.map((x) => x.dataset.view))) === '["table"]');
  // deleting a key
  await A.evaluate(async () => { window.cx.settings.shortcuts = { newTab: "Alt+T" }; await window.cxApi.saveSettings(window.cx.settings); delete window.cx.settings.shortcuts; await window.cxApi.saveSettings(window.cx.settings); });
  check("a removed key is removed from codex.json", !("shortcuts" in (await saved())));
  check("no page errors", !errs.length, errs.join("|"));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all settings sync checks passed"); process.exit(failed ? 1 : 0);
})();
