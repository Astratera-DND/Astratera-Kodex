/** The exact cursor line and scroll of a page are remembered across a restart (reload), and the NPC profile (Race / Age) works. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-pos-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 700 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const para = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const lines = Array.from({ length: 80 }, (_, i) => para("Line number " + i + " of the long page"));
  const long = await mk({ title: "Long page", type: "page", doc: { type: "doc", content: lines } });
  const elf = await mk({ title: "Elf", type: "folk", doc: { type: "doc", content: [{ type: "toggle", attrs: { role: "age" }, content: [para("Alter"), para("Lebensdauer: 100-700 Jahre")] }] } });
  const gob = await mk({ title: "Goblin", type: "monster", props: [{ name: "Lifespan", type: "text", value: "up to 60 years" }] });
  const npc = await mk({ title: "Lirael", type: "npc", doc: { type: "doc", content: [para("She is an Elf of the old court."), para("Alter: 35")] } });
  await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage(id), long); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  // put the cursor into line 55 and scroll there
  await page.evaluate(() => { const ed = window.codexApp.view.editor; let pos = 0; ed.state.doc.descendants((n, p) => { if (n.isText && n.text.startsWith("Line number 55 ")) pos = p + 3; }); ed.commands.setTextSelection(pos); ed.commands.scrollIntoView(); });
  await page.waitForTimeout(300); await page.evaluate(() => { document.querySelector("#content").scrollTop = 1500; }); await page.waitForTimeout(700);
  const before = await page.evaluate(() => ({ sc: document.querySelector("#content").scrollTop, head: window.codexApp.view.editor.state.selection.head }));
  await page.reload(); await page.waitForFunction(() => window.codexApp && window.codexApp.view && window.codexApp.view.editor); await page.waitForTimeout(1200);
  const after = await page.evaluate(() => ({ sc: document.querySelector("#content").scrollTop, head: window.codexApp.view.editor.state.selection.head, line: window.codexApp.view.editor.state.doc.textBetween(window.codexApp.view.editor.state.selection.head - 3, window.codexApp.view.editor.state.selection.head + 12) }));
  check("after a restart the cursor is in the same place", after.head === before.head && /Line number 55/.test((await page.evaluate(() => { const s = window.codexApp.view.editor.state; return s.doc.resolve(s.selection.head).parent.textContent; }))), JSON.stringify({ before, after }));
  check("…and the scroll position is restored", Math.abs(after.sc - before.sc) < 40 && before.sc > 500, JSON.stringify({ before, after }));
  // NPC profile: race dropdown, age, lifespan colouring
  await page.evaluate((id) => window.codexApp.openPage(id), npc); await page.waitForSelector(".cx-race"); await page.waitForTimeout(300);
  const opts = await page.$$eval(".cx-race option", (o) => o.map((x) => x.textContent)); check("the Race dropdown lists Folk and Monster pages", opts.includes("Elf") && opts.includes("Goblin"), opts.join());
  await page.selectOption(".cx-race", elf); await page.waitForTimeout(300);
  check("choosing a race stores a Race relation (and the Location row ignores it)", await page.evaluate(() => window.codexApp.view.page.relations.some((r) => r.name === "Race") && !/Elf/.test(document.querySelectorAll(".cx-meta-row")[3] ? document.querySelectorAll(".cx-meta-row")[3].textContent.replace("Race", "") : "")), "");
  await page.fill(".cx-age", "35"); await page.press(".cx-age", "Enter"); await page.waitForTimeout(500);
  check("age 35 is younger than the Elf range 100–700 (amber)", await page.$(".cx-lifespan.is-young") !== null, await page.textContent(".cx-profile"));
  await page.fill(".cx-age", "300"); await page.press(".cx-age", "Enter"); await page.waitForTimeout(500);
  check("age 300 is typical (green)", await page.$(".cx-lifespan.is-ok") !== null, await page.textContent(".cx-profile"));
  await page.selectOption(".cx-race", gob); await page.waitForTimeout(500);
  check("as a Goblin (up to 60 years, from its property) the same age is too old (red)", await page.$(".cx-lifespan.is-old") !== null, await page.textContent(".cx-profile"));
  // Ctrl+R / resolve: select a race word and an age number in the text
  await page.selectOption(".cx-race", ""); await page.fill(".cx-age", ""); await page.press(".cx-age", "Enter"); await page.waitForTimeout(300);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; let a = 0, z = 0; ed.state.doc.descendants((n, p) => { if (n.isText && n.text.includes("Elf")) { a = p + n.text.indexOf("Elf"); z = a + 3; } }); ed.commands.setTextSelection({ from: a, to: z }); });
  await page.evaluate(() => { const e = window.codexApp.view.editor; const s = e.state.selection; e.view.focus(); e.commands.setTextSelection({ from: s.from, to: s.to }); }); await page.keyboard.press("Alt+r"); await page.waitForTimeout(500);
  check("Resolve (Alt+R) on the word 'Elf' sets the race", await page.evaluate((elf) => window.codexApp.view.raceId() === elf, elf), await page.evaluate(() => JSON.stringify(window.codexApp.view.page.relations)));
  await page.evaluate(() => { const ed = window.codexApp.view.editor; let a = 0, z = 0; ed.state.doc.descendants((n, p) => { if (n.isText && n.text.startsWith("Alter: 35")) { a = p; z = p + 9; } }); ed.commands.setTextSelection({ from: a, to: z }); ed.view.focus(); });
  await page.keyboard.press("Alt+r"); await page.waitForTimeout(500);
  check("Resolve (Alt+R) on 'Alter: 35' sets the age", await page.evaluate(() => window.codexApp.view.ageText() === "35"), await page.evaluate(() => JSON.stringify(window.codexApp.view.page.props)));
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  if (failed) { console.log("\n" + failed + " check(s) FAILED"); process.exit(1); } console.log("\nall checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
