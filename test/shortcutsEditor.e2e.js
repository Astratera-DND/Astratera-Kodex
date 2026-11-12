/** Shortcut editor: text-editor shortcuts, categories, search; a rebound editor key moves for real. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sc-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const id = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), title: "Doc", kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); return pg.id; });
  await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  const html = () => page.evaluate(() => window.codexApp.view.editor.getHTML());
  const type = async (t) => { await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.keyboard.type(t); };
  // defaults still work
  await type("one "); await page.keyboard.press("Control+KeyB"); await page.keyboard.type("bold"); await page.keyboard.press("Control+KeyB");
  check("Ctrl+B is bold by default", /<strong>bold<\/strong>/.test(await html()), await html());
  await page.keyboard.press("Control+Shift+Digit7"); await page.waitForTimeout(200); check("Ctrl+Shift+7 makes a toggle", /data-type="toggle"/.test(await html()));
  // open settings, category list + search
  await page.keyboard.press("Control+Comma"); await page.waitForSelector(".cx-settings");
  const cats = await page.$$eval(".cx-set-cat .cx-set-h", (e) => e.map((x) => x.textContent));
  check("shortcuts are grouped in categories incl. text formatting and blocks", ["Navigation", "Tabs", "Text formatting", "Blocks", "Block actions"].every((c) => cats.includes(c)), cats.join());
  check("bold, toggle list and duplicate are listed", (await page.$$eval(".cx-set-name", (e) => e.map((x) => x.textContent))).join("|").match(/Bold.*Turn into toggle list.*Duplicate block/s) !== null);
  await page.fill("[data-q]", "toggle"); await page.waitForTimeout(150);
  const names = await page.$$eval(".cx-set-name", (e) => e.map((x) => x.textContent)); check("search filters by name", names.length >= 3 && names.every((n) => /toggle/i.test(n)), names.join());
  await page.fill("[data-q]", "ctrl + shift + s"); await page.waitForTimeout(150);
  check("search finds by key", (await page.$$eval(".cx-set-name", (e) => e.map((x) => x.textContent))).includes("Strikethrough"));
  await page.fill("[data-q]", "zzzz"); await page.waitForTimeout(150); check("no hit says so", !!(await page.$(".cx-set-cats .cx-dim")));
  await page.fill("[data-q]", "bold"); await page.waitForTimeout(150);
  // rebind bold to Ctrl+Alt+B, conflict with italic's key is refused
  await page.click('.cx-set-row[data-id="fmtBold"] [data-change]'); await page.keyboard.press("Control+KeyI"); await page.waitForTimeout(150);
  check("an editor key already in use is refused", (await page.textContent('.cx-set-row[data-id="fmtBold"] [data-msg]')).includes("Italic"));
  await page.keyboard.press("Control+Alt+KeyB"); await page.waitForTimeout(400);
  check("Bold is now Ctrl + Alt + B", (await page.textContent('.cx-set-row[data-id="fmtBold"] [data-keys]')).includes("Ctrl + Alt + B"));
  await page.click(".cx-settings [data-x]");
  await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.commands.setContent("<p></p>"); ed.commands.focus("end"); }); await page.keyboard.type("two ");
  await page.keyboard.press("Control+KeyB"); await page.keyboard.type("old"); await page.keyboard.press("Control+KeyB");
  check("the old Ctrl+B no longer makes bold", !/<strong>old/.test(await html()), await html());
  await page.keyboard.press("Control+Alt+KeyB"); await page.keyboard.type("new"); await page.keyboard.press("Control+Alt+KeyB");
  check("the new key makes bold", /<strong>new<\/strong>/.test(await html()), await html());
  // old default key may be given to another action now
  await page.keyboard.press("Control+KeyI"); await page.keyboard.type(" it"); await page.keyboard.press("Control+KeyI"); check("other editor keys keep working", /<em> it<\/em>/.test(await html()));
  // reset brings the default back
  await page.keyboard.press("Control+Comma"); await page.waitForSelector(".cx-settings"); await page.fill("[data-q]", "bold"); await page.click('.cx-set-row[data-id="fmtBold"] [data-reset]'); await page.click(".cx-settings [data-x]"); await page.waitForTimeout(500);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.commands.setContent("<p></p>"); ed.commands.focus("end"); }); await page.waitForTimeout(150); await page.keyboard.type("x "); await page.keyboard.press("Control+KeyB"); await page.keyboard.type("again"); await page.keyboard.press("Control+KeyB");
  check("Reset gives Ctrl+B back", /<strong>again<\/strong>/.test(await html()), await html());
  // a nested card / idea editor use the same table (just check no errors)
  check("no page errors", !errs.length, errs.join("|"));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all shortcut editor checks passed"); process.exit(failed ? 1 : 0);
})();
