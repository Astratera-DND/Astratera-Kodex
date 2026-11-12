/** DC checks in the UI: slash command → new check → chip in a DC Checks section, popover with test roll, editing, library page, pass/fail ladder preview. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-dce-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const id = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), title: "Rusty Gate", kind: "page", parentId: null, type: "location", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); return pg.id; });
  await page.evaluate((id) => window.codexApp.openPage(id), id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);

  // ---- 1. new check from the slash menu
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(300); await page.keyboard.type("/dc check"); await page.waitForSelector(".cx-menu-item");
  const menu = await page.$$eval(".cx-menu-item .cx-menu-title", (n) => n.map((x) => x.textContent)); check("the slash menu offers both DC check commands", menu.some((t) => t.startsWith("DC check (DC Checks section)")) && menu.some((t) => t.startsWith("DC check here")), menu.join("|"));
  await page.keyboard.press("Enter"); await page.waitForSelector(".cx-dc-pick"); check("the picker says there are no checks yet", (await page.textContent(".cx-dc-list")).includes("No DC checks yet"));
  await page.click("[data-new]"); await page.waitForSelector(".cx-dc-modal");
  await page.fill('[data-k="name"]', "Notice the hum"); check("a perception check starts as a scale with two rows", (await page.$$(".cx-dc-modal [data-t]")).length === 2);
  await page.fill('[data-t="0"] textarea', "You hear a faint hum."); await page.fill('[data-t="1"] textarea', "It repeats every few seconds."); await page.fill('[data-t="1"] input[data-f="dc"]', "15");
  await page.fill(".cx-dc-roll", "12"); await page.click("[data-roll]"); check("the preview reveals only the DC 10 row for a 12", (await page.textContent(".cx-dc-result")).includes("faint hum") && !(await page.textContent(".cx-dc-result")).includes("repeats"));
  await page.fill(".cx-dc-roll", "17"); await page.click("[data-roll]"); check("…and both rows for a 17 (tiers stack)", (await page.textContent(".cx-dc-result")).includes("repeats"));
  await page.click("[data-save]"); await page.waitForTimeout(900);
  const chips = await page.$$eval('[data-role="dcchecks"] .cx-dcchip', (e) => e.map((x) => x.textContent)); check("the chip sits in a new DC Checks section", chips.length === 1 && chips[0].includes("Notice the hum"), JSON.stringify(chips));
  const stored = await page.evaluate(async () => (await (await fetch("/api/dcchecks")).json()).checks); check("the check is stored in the workspace with Kurator's shape", stored.length === 1 && stored[0].checkType === "perception" && stored[0].table.length === 2 && stored[0].table[1].dc === 15 && /^dcc_/.test(stored[0].id), JSON.stringify(stored[0]));

  // ---- 2. popover + edit
  await page.click(".cx-dcchip"); await page.waitForSelector(".cx-dcpop"); check("clicking the chip shows the check", (await page.textContent(".cx-dcpop")).includes("faint hum") && (await page.textContent(".cx-dcpop")).includes("DC 15"));
  await page.fill(".cx-dcpop .cx-dc-roll", "11"); await page.keyboard.press("Enter"); check("the popover has its own test roll", (await page.textContent(".cx-dcpop .cx-dc-result")).includes("faint hum"));
  await page.click(".cx-dcpop [data-edit]"); await page.waitForSelector(".cx-dc-modal"); await page.fill('[data-k="name"]', "Hear the hum"); await page.click("[data-save]"); await page.waitForTimeout(700);
  check("renaming the check changes the chip", (await page.textContent(".cx-dcchip")).includes("Hear the hum"));
  await page.waitForTimeout(1200); const saved = await page.evaluate(async (id) => JSON.stringify((await (await fetch("/api/page/" + id)).json()).doc), id);
  check("the page stores only the check id", saved.includes('"type":"dcCheck"') && !saved.includes("Hear the hum"));

  // ---- 3. inline chip
  await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.commands.focus("end"); }); await page.keyboard.press("Escape"); await page.evaluate(() => window.codexApp.view.editor.chain().focus().insertContentAt(1, { type: "paragraph" }).focus(1).run());
  await page.keyboard.type("/dc check here"); await page.waitForTimeout(450); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-dc-pick"); await page.click(".cx-dc-item"); await page.waitForTimeout(500);
  check("‘DC check here’ puts a chip into the text", (await page.$$eval(".cx-prose > p .cx-dcchip, .cx-prose > .ProseMirror > p .cx-dcchip", (e) => e.length)) >= 1 || (await page.$$(".cx-dcchip")).length === 2);

  // ---- 4. library page, pass/fail ladder
  await page.click('[data-nav="dcchecks"]'); await page.waitForSelector(".cx-dc-view"); const lib = await page.textContent(".cx-dc-view");
  check("the library lists the check and where it is used", lib.includes("Hear the hum") && lib.includes("on 1 page"), lib.slice(0, 300));
  await page.click("[data-new]"); await page.waitForSelector(".cx-dc-modal"); await page.selectOption('[data-k="checkType"]', "wisdom");
  check("an ability check starts as pass / fail", (await page.inputValue('[data-k="mode"]')) === "passfail" && (await page.$$(".cx-dc-modal [data-c]")).length === 2);
  await page.fill('[data-k="name"]', "Resist the whisper"); await page.fill("[data-shared-dc]", "14");
  await page.fill('[data-c="0"] textarea', "You shake it off."); await page.fill('[data-c="1"] textarea', "The whisper gets in.");
  await page.click("[data-add-c]"); await page.selectOption('[data-c="2"] select', "failure"); await page.fill('[data-c="2"] input[data-f="occurrence"]', "2"); await page.fill('[data-c="2"] textarea', "It is inside your head now.");
  await page.click("[data-add-c]"); await page.selectOption('[data-c="3"] select', "nat20"); await page.fill('[data-c="3"] textarea', "You hear it clearly – and silence it.");
  for (const v of ["9", "6"]) { await page.fill(".cx-dc-roll", v); await page.click("[data-roll]"); }
  const r1 = await page.textContent(".cx-dc-result"); check("two failures show the ‘2nd’ outcome", r1.includes("Failure") && r1.includes("inside your head") && !r1.includes("whisper gets in"), r1);
  await page.fill(".cx-dc-roll", "20"); await page.click("[data-roll]"); const r2 = await page.textContent(".cx-dc-result"); check("a natural 20 shows success and the nat 20 outcome", r2.includes("Success") && r2.includes("silence it") && r2.includes("shake it off"), r2);
  await page.click("[data-save]"); await page.waitForTimeout(800);
  check("it is in the library as pass / fail DC 14", (await page.textContent(".cx-dc-view")).includes("Wisdom · pass/fail DC 14"));
  const dcs = await page.evaluate(async () => (await (await fetch("/api/dcchecks")).json()).checks.find((c) => c.name === "Resist the whisper")); check("success and failure share the DC; nat 20 keeps its place", dcs && dcs.conditions.filter((k) => k.trigger === "failure").every((k) => k.dc === 14) && dcs.conditions.some((k) => k.trigger === "nat20") && dcs.conditions.some((k) => k.occurrence === 2));
  // duplicate + delete
  await page.locator(".cx-dc-lib", { hasText: "Resist the whisper" }).locator("[data-dup]").click(); await page.waitForTimeout(700); check("duplicate makes a copy", (await page.textContent(".cx-dc-view")).includes("Resist the whisper (copy)"));
  await page.locator(".cx-dc-lib", { hasText: "(copy)" }).locator("[data-edit]").click(); await page.waitForSelector(".cx-dc-modal"); await page.click("[data-delete]"); await page.waitForSelector(".cx-modal-wrap:last-child .cx-btn-danger, .cx-modal .cx-btn-primary, .cx-modal .cx-btn-danger"); await page.locator(".cx-modal button", { hasText: /^Delete$/ }).click(); await page.waitForTimeout(800);
  check("delete removes it", !(await page.textContent(".cx-dc-view")).includes("(copy)") && (await page.evaluate(async () => (await (await fetch("/api/dcchecks")).json()).checks.length)) === 2);
  check("no page errors", !errs.length, errs.join("|"));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all DC check checks passed"); process.exit(failed ? 1 : 0);
})();
