/** v0.42.1: clicking into a toggle list inside an idea (add box or saved idea) must not open a page – toggles carry data-open="true", which the idea link handler took for a page id. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { seed } = require("../scripts/demo-workspace");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-ideatog-")); seed(dir);
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.click('[data-nav="ideas"]'); await page.waitForSelector(".cx-idea-addbox .ProseMirror"); await page.waitForTimeout(400);
  const onIdeas = () => page.evaluate(() => !!document.querySelector(".cx-idea-addbox") && !document.querySelector(".cx-empty"));
  await page.click(".cx-idea-addbox .ProseMirror"); await page.keyboard.press("Control+Shift+7"); await page.keyboard.type("Mod Ideen"); await page.keyboard.press("Enter"); await page.keyboard.type("MedPack (Armor Mod)"); await page.waitForTimeout(200);
  await page.click(".cx-idea-addbox .ProseMirror p"); await page.waitForTimeout(400);
  check("clicking into a toggle list in the add box stays on the Ideas page", await onIdeas(), "");
  await page.keyboard.press("Control+Enter"); await page.waitForTimeout(800);
  const h = await page.evaluateHandle(() => [...document.querySelectorAll(".cx-idea")].find((e) => /Mod Ideen/.test(e.textContent)));
  check("the idea with the toggle list was saved", !!(await h.asElement()), "");
  const p = await h.asElement().$(".ProseMirror p"); await p.click(); await page.waitForTimeout(500);
  check("clicking into the saved idea's toggle text stays on the Ideas page", await onIdeas(), "");
  const arrow = await h.asElement().$(".cx-toggle-arrow"); if (arrow) { await arrow.click(); await page.waitForTimeout(400); }
  check("…also after folding / unfolding it", await onIdeas(), "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); console.log(failed ? failed + " failed" : "idea toggle ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
