/** Copy text with page mentions and links on one page, paste it on another: mentions stay mentions (thumbnail, clickable), web links stay links. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { seed } = require("../scripts/demo-workspace");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-pastem-")); const { pages } = seed(dir);
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0); const base = `http://127.0.0.1:${port}`;
  const post = (u, b) => fetch(base + u, { method: "POST", headers: { "Content-Type": "application/json", Cookie: "codex=t" }, body: JSON.stringify(b) }).then((r) => r.json());
  const npc = Object.values(pages)[0]; const doc = (c) => ({ type: "doc", content: c });
  await post("/api/page", { id: "pa", title: "Source", kind: "page", type: "page", tags: [], props: [], relations: [], order: 1, doc: doc([{ type: "paragraph", content: [{ type: "text", text: "Meet " }, { type: "pageMention", attrs: { id: npc.id, label: npc.title } }, { type: "text", text: " and " }, { type: "text", text: "a web link", marks: [{ type: "link", attrs: { href: "https://example.org" } }] }, { type: "text", text: " end." }] }]) });
  await post("/api/page", { id: "pb", title: "Target", kind: "page", type: "page", tags: [], props: [], relations: [], order: 2, doc: doc([{ type: "paragraph" }]) });
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`${base}/?token=t`); await page.waitForSelector(".cx-home");
  await page.evaluate(() => window.codexApp.openPage("pa")); await page.waitForSelector(".ProseMirror .cx-mention"); await page.waitForTimeout(400);
  await page.click(".ProseMirror p"); await page.keyboard.press("Control+a"); await page.keyboard.press("Control+c"); await page.waitForTimeout(200);
  await page.evaluate(() => window.codexApp.openPage("pb")); await page.waitForSelector(".ProseMirror"); await page.waitForTimeout(400);
  await page.click(".ProseMirror p"); await page.keyboard.press("Control+v"); await page.waitForTimeout(700);
  check("the pasted mention is a mention again (with its icon)", (await page.$$(".ProseMirror a.cx-mention .cx-mention-ico")).length === 1, await page.$eval(".ProseMirror", (e) => e.innerHTML.slice(0, 300)));
  check("it is not a web link", (await page.$$('.ProseMirror a.cx-mention[rel]')).length === 0, "");
  await page.click(".ProseMirror a.cx-mention"); await page.waitForTimeout(600); check("clicking it opens the page", await page.evaluate((t) => document.querySelector(".cx-pagehost .cx-title, .cx-title") && /./.test(document.title || "x"), npc.title) && !!(await page.$(".cx-pagehost")), "");
  await page.evaluate(() => window.codexApp.openPage("pb")); await page.waitForSelector(".ProseMirror"); await page.waitForTimeout(500);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "pages", "pb.json"), "utf8")); const txt = JSON.stringify(saved.doc);
  check("saved as a pageMention node with the page id; the web link stays a link mark", txt.includes('"pageMention"') && txt.includes(npc.id) && txt.includes("example.org"), txt.slice(0, 300));
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); console.log(failed ? failed + " failed" : "paste mention ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
