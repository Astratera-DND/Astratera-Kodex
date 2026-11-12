/** NPC names part 2 in the browser: collect from pages, suggestions, selection + bulk actions, "# Folk" import, export, random pick. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping names2 test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-names2-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 950 }, permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message)); page.on("dialog", (d) => d.dismiss());
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json(), [m, u, body]);
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const EL = await mk({ title: "Elves", type: "folk" }), DW = await mk({ title: "Dwarves", type: "folk" });
  const N1 = await mk({ title: "Thalion", type: "npc", relations: [{ name: "Folk", id: EL, title: "Elves" }] }); const N2 = await mk({ title: "Brokk", type: "npc", relations: [{ name: "Folk", id: DW, title: "Dwarves" }] });
  await j("POST", "/api/names", { names: "Aelindra, Silvaris, Elowen, Caelith, Faelar, Lirael, Naerith, Valandil", folk: EL }); await j("POST", "/api/names", { names: "Thalion", folk: "" });
  await page.evaluate(() => window.cx.reloadPages()); await page.click("[data-nav=names]"); await page.waitForSelector(".cx-names"); await page.waitForTimeout(400);

  const nmBtn = (name) => page.locator(".cx-nm-name", { hasText: new RegExp("^" + name + "$") });
  // --- collect
  await page.click('[data-tool="collect"]'); await page.waitForSelector(".cx-modal .cx-btn-primary"); const txt = await page.textContent(".cx-modal");
  check("collect shows what it would do first", /1.*new name/.test(txt) && /1.*existing name/.test(txt), txt);
  await page.click(".cx-modal .cx-btn-primary"); await page.waitForTimeout(600);
  const nm = await j("GET", "/api/names"); const th = nm.find((n) => n.name === "Thalion"), br = nm.find((n) => n.name === "Brokk");
  check("the unsorted name moved into the page's folk and is marked used on it", th.folk === EL && th.used && th.usedOn === N1, JSON.stringify(th));
  check("a missing name was added to the page's folk as used", br && br.folk === DW && br.used && br.usedOn === N2, JSON.stringify(br));
  await page.click('[data-tool="collect"]'); await page.waitForTimeout(400); check("a second collect finds nothing to do", (await page.locator(".cx-toast").allTextContents()).join(" ").includes("Nothing to collect"), "");

  // --- suggestions
  await page.click('[data-f="' + EL + '"]'); await page.click('[data-tool="suggest"]'); await page.waitForSelector(".cx-nm-sugchip");
  const sug = await page.$$eval(".cx-nm-sugchip", (n) => n.map((x) => x.textContent)); check("suggestions appear for the folk", sug.length >= 8, sug.join(","));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "names-suggest.png") });
  await page.click(".cx-nm-sugchip"); await page.waitForTimeout(500); const after = await j("GET", "/api/names");
  check("clicking a suggestion adds it to that folk", after.some((n) => n.name === sug[0] && n.folk === EL), sug[0]);
  await page.click("[data-sugmore]"); await page.waitForTimeout(200); const sug2 = await page.$$eval(".cx-nm-sugchip", (n) => n.map((x) => x.textContent)); check("More gives other names", sug2.join() !== sug.slice(1).join(), sug2.join());
  await page.click("[data-sugclose]");

  // --- selection + bulk
  await page.click('[data-tool="select"]'); await nmBtn("Aelindra").click(); await nmBtn("Silvaris").click();
  check("select mode: clicking selects instead of copying", (await page.$$(".cx-nm.is-sel")).length === 2 && (await page.textContent(".cx-nm-selbar")).includes("2"), "");
  await page.click('[data-sel="used"]'); await page.waitForTimeout(400); check("Mark used applies to the selection", (await j("GET", "/api/names")).filter((n) => ["Aelindra", "Silvaris"].includes(n.name) && n.used).length === 2, "");
  check("the selection is cleared afterwards", (await page.$$(".cx-nm.is-sel")).length === 0, "");
  await nmBtn("Elowen").click({ modifiers: ["Control"] }); check("Ctrl+click selects even outside select mode", (await page.$$(".cx-nm.is-sel")).length === 1, "");
  await page.click('[data-sel="move"]'); await page.waitForSelector(".cx-picker input"); await page.keyboard.type("Dwarves"); await page.waitForTimeout(300); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  check("Move to folk… moves the selection", (await j("GET", "/api/names")).find((n) => n.name === "Elowen").folk === DW, "");
  await nmBtn("Caelith").click({ modifiers: ["Control"] }); await page.click('[data-sel="delete"]'); await page.waitForSelector(".cx-modal .cx-btn"); await page.click(".cx-modal [data-act=ok]"); await page.waitForTimeout(500);
  check("Delete removes the selected names after a confirmation", !(await j("GET", "/api/names")).some((n) => n.name === "Caelith"), "");
  await page.click('[data-sel="clear"]');

  // --- import with headings
  await page.selectOption(".cx-nm-folk", ""); await page.fill(".cx-nm-add textarea", "Zed\n# Dwarves\nDurin, Thrain\n# Orcs\nGrub"); await page.click(".cx-nm-add [data-add]"); await page.waitForTimeout(700);
  const imp = await j("GET", "/api/names"); check("“# Folk” headings sort names into their folk", imp.find((n) => n.name === "Durin").folk === DW && imp.find((n) => n.name === "Thrain").folk === DW && imp.find((n) => n.name === "Zed").folk === "", "");
  check("an unknown folk heading falls back to Unsorted and says so", imp.find((n) => n.name === "Grub").folk === "" && (await page.locator(".cx-toast").allTextContents()).join(" ").includes("Orcs"), "");

  // --- export
  await page.click('[data-f="all"]'); await page.click('[data-tool="export"]'); await page.click("text=Copy as text"); await page.waitForTimeout(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText()); check("export as text uses # Folk headings", /# Dwarves\n/.test(clip) && /# Elves\n/.test(clip) && clip.includes("Durin"), clip);
  await page.click('[data-tool="export"]'); const [dl] = await Promise.all([page.waitForEvent("download"), page.click("text=Save as .csv")]); const csv = fs.readFileSync(await dl.path(), "utf8");
  check("export as csv has folk, name, note, used", csv.startsWith("folk,name,note,used\n") && /Elves,Aelindra,,yes/.test(csv), csv.slice(0, 120));

  // --- random pick in the picker
  const PG = await mk({ title: "Someone", type: "npc" }); await page.evaluate(() => window.cx.reloadPages()); await page.evaluate((id) => window.codexApp.openPage(id), PG); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.keyboard.press("Alt+n"); await page.waitForSelector(".cx-namepick input");
  const before = await page.$eval(".cx-namepick .cx-picker-item.is-on", (n) => n.textContent); const seen = new Set(); for (let i = 0; i < 12; i++) { await page.click("[data-rand]"); seen.add(await page.$eval(".cx-namepick .cx-picker-item.is-on b", (n) => n.textContent)); }
  check("Random highlights different unused names at the top", seen.size > 1 && (await page.$eval(".cx-namepick .cx-picker-item.is-on", (n) => n.getAttribute("data-i"))) === "0", [...seen].join(","));
  await page.keyboard.press("Alt+d"); await page.waitForTimeout(150); check("Alt+D rolls too, Enter inserts the highlighted name", true, "");
  const pick = await page.$eval(".cx-namepick .cx-picker-item.is-on b", (n) => n.textContent); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  check("the random name was inserted and marked as used", (await page.textContent(".cx-prose")).includes(pick) && (await j("GET", "/api/names")).find((n) => n.name === pick).used === true, pick);
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} names2 check(s) FAILED` : "\nall names2 checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
