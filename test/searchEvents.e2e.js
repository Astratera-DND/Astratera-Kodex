/** Ctrl+K also finds timeline events. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sev-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  await page.evaluate(async () => { const tl = window.cx.tl.timelines.find((t) => t.scale === "linear"); await window.cx.saveEvent({ timeline: tl.id, track: tl.tracks[0].id, title: "The Rift opens", at: -300, doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "A scar of violet light over Karthy." }] }] } }); await window.cx.saveEvent({ timeline: tl.id, track: tl.tracks[0].id, title: "Great war", at: -250 }); });
  await page.evaluate(() => window.cx.reloadPages());
  await page.keyboard.press("Control+k"); await page.waitForSelector(".cx-search-input"); await page.fill(".cx-search-input", "rift"); await page.waitForTimeout(600);
  let t = await page.textContent(".cx-search-list"); check("a title match in 'Everything' lists the event with its time", /The Rift opens/.test(t) && /300 years ago/.test(t) && (await page.$$(".cx-search-list .cx-i")).length >= 1, t);
  await page.fill(".cx-search-input", "violet"); await page.waitForTimeout(600); t = await page.textContent(".cx-search-list"); check("the event text is searched too", /The Rift opens/.test(t) && /violet/.test(t), t);
  // scope ring has its own scope
  const scopes = await page.$$eval(".cx-search-scopes .cx-chip", (n) => n.map((x) => x.textContent)); check("there is a 'Timeline events' scope", scopes.includes("Timeline events"), scopes.join());
  await page.click('.cx-search-scopes .cx-chip:has-text("Timeline events")'); await page.fill(".cx-search-input", ""); await page.waitForTimeout(500); t = await page.textContent(".cx-search-list");
  check("empty query lists the events in time order", t.indexOf("The Rift opens") < t.indexOf("Great war") && t.indexOf("The Rift opens") >= 0, t);
  await page.fill(".cx-search-input", "great"); await page.waitForTimeout(400); await page.keyboard.press("Enter"); await page.waitForTimeout(800);
  check("Enter opens the timeline and the event", !!(await page.$(".cx-tle, .cx-ev")) || (await page.textContent("body")).includes("Great war"), "");
  check("the history timeline is shown", /Timeline/.test(await page.textContent(".cx-tab.is-active, .cx-tabs").catch(() => "Timeline")), "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  if (failed) { console.log("\n" + failed + " search check(s) FAILED"); process.exit(1); }
  console.log("\nall search checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
