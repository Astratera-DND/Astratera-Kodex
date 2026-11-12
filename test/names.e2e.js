/** NPC names in the browser: the Names page and the quick picker on a page. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping names test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-names-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json(), [m, u, body]);
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const DR = await mk({ title: "Drakespawn", type: "folk" }), PA = await mk({ title: "Patchling", type: "folk" });
  const NPC = await mk({ title: "", type: "npc", relations: [{ id: DR, title: "Drakespawn" }] });
  await page.evaluate(() => window.cx.reloadPages());
  // --- the Names page
  await page.click("[data-nav=names]"); await page.waitForSelector(".cx-names");
  await page.selectOption(".cx-nm-folk", DR); await page.fill(".cx-nm-add textarea", "Vrakk\nSsethra, Korrin"); await page.click(".cx-nm-add [data-add]"); await page.waitForTimeout(500);
  await page.selectOption(".cx-nm-folk", PA); await page.fill(".cx-nm-add textarea", "Pip, Tolly"); await page.click(".cx-nm-add [data-add]"); await page.waitForTimeout(500);
  const all = await j("GET", "/api/names"); check("names are added in bulk to the chosen folk", all.length === 5 && all.filter((n) => n.folk === DR).length === 3 && all.filter((n) => n.folk === PA).length === 2, JSON.stringify(all.map((n) => n.name + ":" + n.folk.slice(0, 4))));
  await page.click('[data-f="all"]'); await page.waitForTimeout(150); check("they are shown grouped under the folk names", (await page.textContent(".cx-nm-list")).includes("Drakespawn") && (await page.textContent(".cx-nm-list")).includes("Patchling") && (await page.$$(".cx-nm")).length === 5);
  await page.locator(".cx-nm", { hasText: "Pip" }).hover(); await page.locator(".cx-nm", { hasText: "Pip" }).locator('[data-a="used"]').click(); await page.waitForTimeout(400);
  check("a name can be marked as used", (await j("GET", "/api/names")).find((n) => n.name === "Pip").used === true && (await page.$$(".cx-nm.is-used")).length === 1);
  await page.click('[data-f="' + PA + '"]'); await page.waitForTimeout(150); check("the folk chips filter the list (counts unused)", (await page.$$(".cx-nm")).length === 2);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "names-page.png") });
  // --- quick picker on an NPC page: the folk of the NPC is preselected
  await page.evaluate((id) => window.codexApp.openPage(id), NPC); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(300); await page.keyboard.press("Alt+n"); await page.waitForSelector(".cx-namepick");
  const items = await page.$$eval(".cx-namepick .cx-picker-item b", (n) => n.map((x) => x.textContent)); check("Alt+N opens the picker with the NPC's folk preselected (only unused Drakespawn names)", items.sort().join() === "Korrin,Ssethra,Vrakk", items.join());
  await page.keyboard.type("ssethr"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  check("Enter inserts the name at the cursor", (await page.evaluate(() => window.codexApp.view.editor.getText())).includes("Ssethra"));
  const used = (await j("GET", "/api/names")).find((n) => n.name === "Ssethra"); check("and marks it as used on this page", used.used && used.usedOn === NPC, JSON.stringify(used));
  // --- a brand new name typed into the picker, set as the page title
  await page.keyboard.press("Alt+n"); await page.waitForSelector(".cx-namepick"); await page.keyboard.type("Xanthe"); await page.waitForTimeout(150);
  check("a typed name offers to be added", (await page.textContent(".cx-namepick .cx-picker-list")).includes("Add “Xanthe”") && (await page.textContent(".cx-namepick .cx-picker-list")).includes("Drakespawn"));
  await page.keyboard.press("Shift+Enter"); await page.waitForTimeout(600);
  check("Shift+Enter uses it as the page title", (await page.textContent(".cx-title")) === "Xanthe", await page.textContent(".cx-title"));
  const xn = (await j("GET", "/api/names")).find((n) => n.name === "Xanthe"); check("the new name is stored under the NPC's folk and used", xn && xn.folk === DR && xn.used, JSON.stringify(xn));
  // --- slash command
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(300); await page.keyboard.press("Enter"); await page.keyboard.type("/npc name"); await page.waitForSelector(".cx-menu-item:has-text('NPC name')"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-namepick");
  check("/npc name opens the same picker", true); await page.keyboard.press("Escape"); await page.waitForTimeout(200); check("Esc closes it without changes", (await page.$$(".cx-namepick")).length === 0);
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} names check(s) FAILED` : "\nall names checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
