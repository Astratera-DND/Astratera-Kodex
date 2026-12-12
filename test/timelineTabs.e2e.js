/** Two timeline tabs keep their own timeline (they used to follow each other). */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-tltabs-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const ids = await page.evaluate(() => window.cx.tl.timelines.map((t) => t.id)); const [A, B] = ids;
  const on = () => page.$eval(".cx-tlv-tab.is-on[data-tl]", (e) => e.dataset.tl);
  const tabLocs = () => page.evaluate(() => window.codexApp.tabs.map((t) => t.hist[t.i]));
  await page.evaluate(() => window.codexApp.openPage("timeline")); await page.waitForSelector(".cx-tlv-tab[data-tl]"); await page.waitForTimeout(300);
  await page.click(`.cx-tlv-tab[data-tl="${B}"]`); await page.waitForTimeout(300);
  check("tab 1 shows the second timeline", (await on()) === B, await on());
  check("…and remembers it in its location", (await tabLocs())[(await tabLocs()).length - 1] === "timeline:" + B, JSON.stringify(await tabLocs()));
  await page.evaluate(() => window.codexApp.openPage("timeline", { newTab: true })); await page.waitForSelector(".cx-tlv-tab[data-tl]"); await page.waitForTimeout(400);
  await page.click(`.cx-tlv-tab[data-tl="${A}"]`); await page.waitForTimeout(300);
  check("tab 2 can show the other timeline", (await on()) === A, await on());
  const tabs = await page.$$(".cx-tab"); const n = tabs.length;
  await page.click(`.cx-tab[data-i="${n - 2}"]`); await page.waitForSelector(".cx-tlv-tab[data-tl]"); await page.waitForTimeout(300);
  check("switching back: tab 1 still shows its own timeline", (await on()) === B, await on());
  await page.click(`.cx-tab[data-i="${n - 1}"]`); await page.waitForSelector(".cx-tlv-tab[data-tl]"); await page.waitForTimeout(300);
  check("…and tab 2 its own", (await on()) === A, await on());
  check("the tab titles tell them apart", new Set(await page.$$eval(".cx-tab", (l) => l.map((x) => x.title))).size >= 2 && (await page.$$eval(".cx-tab", (l) => l.map((x) => x.title))).filter((t) => /^Timeline · /.test(t)).length === 2, JSON.stringify(await page.$$eval(".cx-tab", (l) => l.map((x) => x.title))));
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all ok"); process.exit(failed ? 1 : 0);
})();
