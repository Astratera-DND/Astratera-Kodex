/** Ideas page: tags are individual (suggestions complete one tag at a time), coloured, an idea can be created straight on a page. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { seed } = require("../scripts/demo-workspace");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-itags-")); const { ws, pages } = seed(dir);
  // the case from real life: one idea whose "group" is a whole line
  fs.writeFileSync(path.join(dir, "ideas.json"), JSON.stringify([{ id: "i1", text: "Ruins audio logs", pageId: null, kind: "idea", group: "Architects, Ruinen, Encounter, Lore", createdAt: "2026-11-01T10:00:00Z", done: false }, { id: "i2", text: "Second idea", pageId: null, kind: "idea", group: "Lore", createdAt: "2026-11-01T11:00:00Z", done: false }]));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(600);
  await page.click('[data-nav="ideas"]'); await page.waitForSelector(".cx-idea"); await page.waitForTimeout(400);
  const chips = await page.$$eval(".cx-tagchip", (n) => n.map((x) => x.dataset.gf));
  check("the old one-line group is four separate tags in the filter", ["Architects", "Ruinen", "Encounter", "Lore"].every((t) => chips.includes(t)) && !chips.some((c) => c.includes(",")), chips.join("|"));
  check("an idea shows its tags as separate chips", (await page.$$eval('.cx-idea[data-id="i1"] .cx-grp', (n) => n.map((x) => x.dataset.grp))).join("|") === "Architects|Ruinen|Encounter|Lore", "");
  check("tags are coloured (a data-c on every chip)", await page.$$eval(".cx-tagchip", (n) => n.every((x) => x.dataset.c)), "");

  // the tag field suggests ONE tag at a time and completes the last word
  await page.click(".cx-idea-grpin"); await page.fill(".cx-idea-grpin", "Arch"); await page.waitForTimeout(200);
  const sug = await page.$$eval(".cx-tagsug-it", (n) => n.map((x) => x.textContent.replace(/\d+$/, "")));
  check("typing “Arch” suggests the single tag “Architects”", sug.length === 1 && sug[0] === "Architects", sug.join("|"));
  await page.click(".cx-tagsug-it"); check("picking it completes the word and starts the next tag", (await page.inputValue(".cx-idea-grpin")) === "Architects, ", await page.inputValue(".cx-idea-grpin"));
  await page.type(".cx-idea-grpin", "Lo"); await page.waitForTimeout(200);
  const sug2 = await page.$$eval(".cx-tagsug-it", (n) => n.map((x) => x.textContent.replace(/\d+$/, "")));
  check("after a comma only the new word is matched (and chosen tags are left out)", sug2.join("|") === "Lore", sug2.join("|"));
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); check("keyboard: ArrowDown + Enter picks", (await page.inputValue(".cx-idea-grpin")) === "Architects, Lore, ", await page.inputValue(".cx-idea-grpin"));

  // an idea created straight on a page
  await page.click(".cx-idea-target"); await page.waitForSelector(".cx-modal input, .cx-picker input"); await page.keyboard.type("Mara"); await page.waitForTimeout(400); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  check("the target button names the chosen page", /Captain Mara Voss/.test(await page.textContent(".cx-idea-target")), await page.textContent(".cx-idea-target"));
  await page.click(".cx-idea-addbox .ProseMirror"); await page.keyboard.type("Her hand clicks when she lies"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(700);
  const added = JSON.parse(fs.readFileSync(path.join(dir, "ideas.json"), "utf8")).find((i) => i.text.includes("hand clicks"));
  check("the idea is saved on that page with its two tags", added && added.pageId === pages.mara.id && added.groups.join("|") === "Architects|Lore", JSON.stringify(added));
  check("it appears under the page in the list", /Captain Mara Voss/.test(await page.textContent(".cx-idea-list")), "");

  // colour of a tag: right-click → colour
  await page.click('.cx-tagchip[data-gf="Lore"]', { button: "right" }); await page.waitForSelector(".cx-menu-item >> text=Purple"); await page.click(".cx-menu-item >> text=Purple"); await page.waitForTimeout(500);
  check("choosing a colour recolours the tag everywhere", (await page.$$eval('.cx-grp[data-grp="Lore"]', (n) => n.map((x) => x.dataset.c))).every((c) => c === "purple") && (await page.evaluate(() => window.cx.settings.ideaGroupColors.lore)) === "purple", "");
  // rename one of four tags only touches that tag
  await page.click('.cx-tagchip[data-gf="Ruinen"]', { button: "right" }); await page.click(".cx-menu-item >> text=Rename or merge"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Ruins"); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
  check("renaming one tag leaves the others on the idea", (await page.$$eval('.cx-idea[data-id="i1"] .cx-grp', (n) => n.map((x) => x.dataset.grp))).join("|") === "Architects|Ruins|Encounter|Lore", "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
