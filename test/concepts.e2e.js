/** Concepts: split an old page, the three-pane viewer, categories, search (Alt+K), new concept in the Concepts folder. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { seed } = require("../scripts/demo-workspace");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const P = (t) => ({ type: "paragraph", attrs: { indent: 0 }, content: [{ type: "text", text: t }] });
const TG = (title, ...kids) => ({ type: "toggle", attrs: { indent: 0, open: false, level: 0 }, content: [P(title), ...kids.map((k) => (typeof k === "string" ? P(k) : k))] });
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-concepts-")); seed(dir);
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const base = `http://127.0.0.1:${port}`; const post = (u, b) => fetch(base + u, { method: "POST", headers: { "Content-Type": "application/json", Cookie: "codex=t" }, body: JSON.stringify(b) }).then((r) => r.json());
  // the old page: nine toggles, one nested
  await post("/api/page", { id: "src-konz", title: "Konzepte", kind: "page", type: "page", parentId: null, tags: [], props: [], relations: [], order: 1, doc: { type: "doc", content: [
    TG("Währung", "Gold Units = GP"), TG("Waffen", "Ranged weapons use the Gunslinger rules.", TG("Gunslinger Regeln", "Roll d20 plus Dex.")), TG("Rüstungen", "Armour has slots."),
    TG("Raumschiffe", "Ships have a hull and a drive."), TG("Reisen", "Travel takes days between systems."), TG("Sauerstoff", "A suit holds eight hours of oxygen."), TG("Kommunikation", "The Resonance Chain carries messages."), TG("Energie", "Cells power everything."), TG("Sprüche & Flüche", "Frak the Warden!")] } });
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1500, height: 950 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`${base}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(600);

  // ---- the splitter (Home › Tools)
  await page.click('[data-tool="splitc"]'); await page.waitForSelector(".cx-conv-row"); await page.waitForTimeout(300);
  const rows = await page.$$eval(".cx-conv-row", (n) => n.map((x) => [x.querySelector(".cx-split-t").textContent, x.querySelector(".cx-split-cat") && x.querySelector(".cx-split-cat").selectedOptions[0].textContent]));
  check("the preview lists one concept per toggle with a suggested category", rows.length === 9 && rows[0][0] === "Währung" && rows[0][1] === "Economy & Trade" && rows[1][1] === "Weapons & Gear" && rows[3][1] === "Ships & Travel" && rows[5][1] === "Survival & Environment" && rows[8][1] === "Sayings & Adverts", JSON.stringify(rows));
  await page.selectOption('.cx-conv-row:nth-child(8) .cx-split-cat', ""); await page.uncheck('.cx-conv-row:nth-child(9) [data-on]');
  await page.click("[data-apply]"); await page.waitForSelector("[data-go]"); await page.waitForTimeout(400);
  const idx = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")); const cs = idx.filter((m) => m.type === "concept"); const grp = idx.find((m) => m.typeGroup === "concept");
  check("8 concepts were made (one unticked), all in the 'Concepts' folder", cs.length === 8 && grp && grp.title === "Concepts" && cs.every((m) => m.parentId === grp.id), cs.length + " " + JSON.stringify(grp));
  check("categories were stored; the one changed to Unsorted has none", cs.find((m) => m.title === "Waffen").conceptCat === "gear" && !cs.find((m) => m.title === "Energie").conceptCat, JSON.stringify(cs.map((m) => [m.title, m.conceptCat])));
  const waffen = JSON.parse(fs.readFileSync(path.join(dir, "pages", cs.find((m) => m.title === "Waffen").id + ".json"), "utf8"));
  check("the toggle's content moved over; nested toggles stay toggles; the title line is not repeated", waffen.doc.content.length === 2 && waffen.doc.content[1].type === "toggle" && !/"Waffen"/.test(JSON.stringify(waffen.doc)), JSON.stringify(waffen.doc).slice(0, 160));
  check("the source page is untouched", JSON.parse(fs.readFileSync(path.join(dir, "pages", "src-konz.json"), "utf8")).doc.content.length === 9, "");
  const again = await post("/api/tools/split-concepts", { sourceId: "src-konz" }); check("running it again skips what exists", again.items.filter((i) => i.existing).length === 8 && again.items.filter((i) => !i.existing).length === 1, JSON.stringify(again.items.map((i) => i.existing)));
  await page.click("[data-go]"); await page.waitForSelector(".cx-cv"); await page.waitForTimeout(700);

  // ---- the viewer
  const main = await page.$$eval(".cx-cv-nav1 .cx-cv-cat", (n) => n.map((x) => [x.querySelector(".cx-cv-name").textContent, x.dataset.c, x.querySelector(".cx-cv-n").textContent]));
  check("column 1: pinned-less, All concepts, the main categories coloured, Unsorted last", main[0][0] === "All concepts" && main[0][2] === "8" && main.some((m) => m[0] === "Ships & Travel" && m[1] === "orange" && m[2] === "2") && main[main.length - 1][0] === "Unsorted" && main.some((m) => m[0] === "Economy & Trade" && m[1] === "yellow"), JSON.stringify(main));
  check("the sidebar has a Concepts entry with the count", /Concepts\s*8/.test(await page.textContent('[data-nav="concepts"]')), await page.textContent('[data-nav="concepts"]'));
  check("all 8 concepts show in the content", (await page.$$(".cx-cv-item")).length === 8 && (await page.$$(".cx-cv-band")).length >= 5, (await page.$$(".cx-cv-item")).length);
  await page.click('.cx-cv-nav1 .cx-cv-cat[data-id="ships"]'); await page.waitForTimeout(500);
  const ships = await page.$$eval(".cx-cv-item .cx-cv-title", (n) => n.map((x) => x.textContent)); check("clicking a category shows its concepts combined", ships.join() === "Raumschiffe,Reisen", ships.join());
  check("column 2 lists the concepts of the level when there are no sub-categories yet", (await page.$$eval(".cx-cv-nav2 .cx-cv-page", (n) => n.map((x) => x.textContent))).join() === "Raumschiffe,Reisen", "");
  check("the items carry the category colour", (await page.$$eval(".cx-cv-item", (n) => n.map((x) => x.dataset.c))).every((c) => c === "orange"), "");
  await page.waitForSelector(".cx-cv-item .ProseMirror"); check("the text is rendered (read-only)", /hull and a drive/.test(await page.textContent(".cx-cv-main")) && (await page.getAttribute(".cx-cv-item .ProseMirror", "contenteditable")) === "false", "");

  // sub-categories: add two, one with a child; drill in, back
  await page.click('[data-addsub="ships"]'); await page.fill(".cx-modal input", "Ship types"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  await page.click('[data-addsub]'); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Travel rules"); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  const subs = await page.$$eval(".cx-cv-nav2 .cx-cv-cat", (n) => n.map((x) => x.querySelector(".cx-cv-name").textContent));
  check("sub-categories show in column 2", subs.includes("Ship types") && subs.includes("Travel rules"), subs.join());
  check("the colour of a sub-category is its parent's", (await page.$$eval('.cx-cv-nav2 .cx-cv-cat[data-c]', (n) => n.filter((x) => /Ship types/.test(x.textContent)).map((x) => x.dataset.c)))[0] === "orange", "");
  // drag "Raumschiffe" (column 2 title) onto "Ship types"
  const stId = await page.$eval('.cx-cv-nav2 .cx-cv-cat:has-text("Ship types")', (e) => e.dataset.id);
  await page.dragAndDrop('.cx-cv-nav2 .cx-cv-page:has-text("Raumschiffe")', `.cx-cv-nav2 .cx-cv-cat[data-id="${stId}"]`); await page.waitForTimeout(700);
  await page.waitForTimeout(900); // index.json is written a moment after a save
  check("dragging a concept onto a category moves it", JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")).find((m) => m.title === "Raumschiffe").conceptCat === stId, "");
  await page.click('.cx-cv-nav2 .cx-cv-cat:has-text("Ship types")'); await page.waitForTimeout(400);
  check("a leaf sub-category shows only its concepts, the siblings stay in column 2", (await page.$$eval(".cx-cv-item .cx-cv-title", (n) => n.map((x) => x.textContent))).join() === "Raumschiffe" && (await page.$$(".cx-cv-nav2 .cx-cv-cat")).length >= 3, "");
  await page.click('.cx-cv-nav2 .cx-cv-cat:has-text("Everything in")'); await page.waitForTimeout(400);
  check("'Everything in …' shows the whole category again, with its sub-category", (await page.$$eval(".cx-cv-item .cx-cv-title", (n) => n.map((x) => x.textContent))).sort().join() === "Raumschiffe,Reisen", "");
  // make a child under Ship types to test the back button
  await page.hover('.cx-cv-nav2 .cx-cv-cat:has-text("Ship types")'); await page.click('.cx-cv-nav2 .cx-cv-cat:has-text("Ship types") .cx-cv-more'); await page.click('.cx-menu-item:has-text("Add sub-category")'); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Freighters"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  check("adding under a sub-category drills into it, with a back button", (await page.textContent(".cx-cv-back")).includes("Ships & Travel") && /Freighters/.test(await page.textContent(".cx-cv-nav2")), await page.textContent(".cx-cv-nav2"));
  check("the breadcrumb shows the full path", /Ships & Travel\s*›\s*Ship types/.test(await page.textContent(".cx-cv-crumbs")), await page.textContent(".cx-cv-crumbs"));
  await page.click(".cx-cv-back"); await page.waitForTimeout(300); check("back returns one level (no back button at the top level)", !(await page.$(".cx-cv-back")) && /Ships & Travel/.test(await page.textContent(".cx-cv-nav2 .cx-cv-navhead")), "");

  // search in the viewer
  await page.fill(".cx-cv-q", "Resonance"); await page.waitForTimeout(700);
  check("search finds a concept by its text, across categories", (await page.$$eval(".cx-cv-item .cx-cv-title", (n) => n.map((x) => x.textContent))).join() === "Kommunikation", (await page.$$eval(".cx-cv-item .cx-cv-title", (n) => n.map((x) => x.textContent))).join());
  await page.fill(".cx-cv-q", ""); await page.waitForTimeout(500);

  // fold, pin, edit
  await page.click('.cx-cv-nav1 .cx-cv-cat[data-id="gear"]'); await page.waitForTimeout(500);
  await page.click('.cx-cv-item:has-text("Waffen") [data-a="fold"]'); check("an item can be folded", await page.$eval('.cx-cv-item:has-text("Waffen")', (e) => e.classList.contains("is-folded")), "");
  await page.click('.cx-cv-item:has-text("Rüstungen") [data-a="pin"]'); await page.waitForTimeout(500);
  check("pinning adds a Pinned entry to column 1", /Pinned/.test(await page.textContent(".cx-cv-nav1")), await page.textContent(".cx-cv-nav1"));
  check("pins are stored in the settings", (JSON.parse(fs.readFileSync(path.join(dir, "codex.json"), "utf8")).conceptPins || []).length === 1, "");
  await page.click("[data-edit]"); await page.waitForTimeout(900); if (process.env.DBG) console.log(await page.$$eval(".cx-cv-item",(n)=>n.map((x)=>[x.dataset.id,x.className,x.querySelectorAll(".ProseMirror").length,x.textContent.slice(0,40)])), errs); await page.click('.cx-cv-item:has(.cx-cv-title-in[value="Rüstungen"]) .ProseMirror'); await page.keyboard.press("Control+End"); await page.keyboard.type(" Heavy plates add weight."); await page.waitForTimeout(1200);
  const rid = cs.find((m) => m.title === "Rüstungen").id; check("editing in the viewer saves into the page", /Heavy plates add weight/.test(fs.readFileSync(path.join(dir, "pages", rid + ".json"), "utf8")), "");
  await page.click("[data-edit]"); await page.waitForTimeout(300);

  // new concept: lands in the Concepts folder, in the selected category, ready to type
  await page.click("[data-new]"); await page.waitForSelector(".cx-cv-title-in:focus"); await page.keyboard.type("Plasma ammo"); await page.waitForTimeout(900);
  const idx2 = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")); const made = idx2.find((m) => m.title === "Plasma ammo");
  check("a new concept sits in the Concepts folder and in the open category", made && made.type === "concept" && made.parentId === grp.id && made.conceptCat === "gear", JSON.stringify(made));
  await page.click("[data-edit]"); await page.waitForTimeout(300);

  // hide / show the navigation
  await page.click("[data-navtoggle]"); await page.waitForTimeout(250); check("the navigation can be hidden", !(await page.isVisible(".cx-cv-nav1")) && !(await page.isVisible(".cx-cv-nav2")), "");
  await page.click("[data-navtoggle]"); await page.waitForTimeout(250); check("…and shown again", await page.isVisible(".cx-cv-nav1"), "");

  // category menu: rename, colour, delete
  await page.hover('.cx-cv-nav1 .cx-cv-cat[data-id="flavor"]'); await page.click('.cx-cv-nav1 .cx-cv-cat[data-id="flavor"] .cx-cv-more'); await page.click('.cx-menu-item:has-text("Rename")'); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Slang & Ads"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  check("a category can be renamed (stored in the settings)", (JSON.parse(fs.readFileSync(path.join(dir, "codex.json"), "utf8")).conceptCats || []).some((c) => c.name === "Slang & Ads"), "");
  await page.hover('.cx-cv-nav1 .cx-cv-cat[data-id="flavor"]'); await page.click('.cx-cv-nav1 .cx-cv-cat[data-id="flavor"] .cx-cv-more'); await page.click('.cx-menu-item:has-text("Colour")'); await page.click('.cx-menu-item:has-text("Pink")'); await page.waitForTimeout(400);
  check("…and recoloured", (await page.getAttribute('.cx-cv-nav1 .cx-cv-cat[data-id="flavor"]', "data-c")) === "pink", "");
  await page.hover('.cx-cv-nav1 .cx-cv-cat[data-id="flavor"]'); await page.click('.cx-cv-nav1 .cx-cv-cat[data-id="flavor"] .cx-cv-more'); await page.click('.cx-menu-item:has-text("Delete category")'); await page.click('[data-act="ok"]'); await page.waitForTimeout(600);
  check("deleting a category keeps its pages (they become Unsorted)", !(await page.$('.cx-cv-nav1 .cx-cv-cat[data-id="flavor"]')) && JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")).filter((m) => m.type === "concept").length === 9, "");

  // ---- search from anywhere: Alt+K
  await page.evaluate(() => window.codexApp.openPage("home")); await page.waitForSelector(".cx-home"); await page.keyboard.press("Alt+k"); await page.waitForSelector(".cx-search-input"); await page.waitForTimeout(500);
  check("Alt+K opens the search on the Concepts scope", /is-on[^>]*>Concepts/.test(await page.innerHTML(".cx-search-scopes")) || (await page.textContent(".cx-search-scopes .is-on")) === "Concepts", await page.textContent(".cx-search-scopes .is-on"));
  const first = await page.$$eval(".cx-search-item", (n) => n.map((x) => x.textContent)); check("pinned concepts come first, every row names its category", /★ Rüstungen/.test(first[0]) && /Weapons & Gear/.test(first[0]), first[0]);
  await page.keyboard.type("oxygen"); await page.waitForTimeout(700); check("typing searches the full text of the concepts", /Sauerstoff/.test(await page.textContent(".cx-search-list")) && (await page.$$(".cx-search-item")).length === 1, await page.textContent(".cx-search-list"));
  await page.keyboard.press("Enter"); await page.waitForSelector("#peek:not([hidden]) .ProseMirror"); await page.waitForTimeout(500);
  check("Enter opens the concept in the side panel; the page you were on stays", !(await page.isHidden("#peek")) && /oxygen/i.test(await page.textContent("#peek")) && (await page.$(".cx-home")) !== null, "");
  // a concept page has its category row
  await page.evaluate((id) => window.codexApp.openPage(id), cs.find((m) => m.title === "Sauerstoff").id); await page.waitForSelector(".cx-concept-cat"); await page.waitForTimeout(400);
  check("a concept page shows its category and a link to the viewer", /Survival/.test(await page.textContent(".cx-concept-cat")) && (await page.$(".cx-concept-open")) !== null, await page.textContent(".cx-concept-cat"));
  await page.click(".cx-concept-cat"); await page.click('.cx-menu-item:has-text("Energy & Technology")'); await page.waitForTimeout(900); await page.waitForTimeout(900); // the index file follows a moment after the save
  check("changing the category on the page is stored", JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")).find((m) => m.title === "Sauerstoff").conceptCat === "energy", "");
  // Ctrl+K has the chip too
  await page.keyboard.press("Control+k"); await page.waitForSelector(".cx-search-scopes"); check("Ctrl+K lists Concepts as a scope chip", /Concepts/.test(await page.textContent(".cx-search-scopes")), ""); await page.keyboard.press("Escape");

  // ---- notes from use: typing in a title keeps the cursor; long names wrap; concepts of sub-categories are in the level list; section icons use the colour
  await page.evaluate(() => window.codexApp.openPage("concepts")); await page.waitForSelector(".cx-cv-item"); await page.waitForTimeout(500);
  await page.click('.cx-cv-nav1 .cx-cv-cat[data-id="ships"]'); await page.waitForTimeout(500);
  const lvl = await page.$$eval(".cx-cv-nav2 .cx-cv-page", (n) => n.map((x) => x.textContent)); check("the level list also names concepts that sit in a sub-category (with its name)", lvl.some((t) => /Raumschiffe.*Ship types/.test(t)) && lvl.some((t) => /Reisen/.test(t)), lvl.join("|"));
  await page.click("[data-edit]"); await page.waitForSelector(".cx-cv-title-in"); await page.click(".cx-cv-title-in"); await page.keyboard.press("End");
  for (const ch of "ABCDE") { await page.keyboard.type(ch); await page.waitForTimeout(650); }
  const keep = await page.evaluate(() => ({ focused: document.activeElement && document.activeElement.classList.contains("cx-cv-title-in"), v: document.activeElement && document.activeElement.value })); check("typing in a concept title keeps the cursor in it through the saves", keep.focused && /ABCDE$/.test(keep.v), JSON.stringify(keep));
  await page.click("[data-edit]"); await page.waitForTimeout(300);
  await page.click("[data-addcat]"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "A very long category name that needs several lines"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  const wrapOk = await page.$$eval(".cx-cv-nav1 .cx-cv-name", (n) => n.filter((x) => /very long/.test(x.textContent)).map((x) => x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().height > 24)); check("a long category name wraps instead of being cut off", wrapOk[0] === true, JSON.stringify(wrapOk));
  await post("/api/page", { id: "sec1", title: "Sections", kind: "page", type: "page", parentId: null, tags: [], props: [], relations: [], order: 9, doc: { type: "doc", content: [{ type: "toggle", attrs: { indent: 0, open: true, level: 0, role: "history" }, content: [P("History"), P("long ago")] }] } });
  await page.evaluate(() => window.cx.reloadPages()); await page.evaluate(() => window.codexApp.openPage("sec1")); await page.waitForSelector(".cx-toggle-badge:not([hidden])"); await page.waitForTimeout(400);
  const bs = await page.$eval(".cx-toggle-badge", (e) => e.style.getPropertyValue("--ik")); check("a section's icon takes the colour of its colour band", /--c-[a-z]+/.test(bs), bs);
  await page.keyboard.press("Escape"); await page.click(".ProseMirror"); await page.keyboard.press("Alt+a"); await page.waitForSelector(".cx-picker-item .cx-pk-ic"); const pk = await page.$$eval(".cx-picker-item .cx-pk-ic", (n) => n.map((x) => x.getAttribute("style"))); check("the Alt+A menu colours the role icons too", pk.length > 5 && pk.every((x) => /--ik:var\(--c-/.test(x)), pk.slice(0, 3).join("|")); await page.keyboard.press("Escape");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); console.log(failed ? failed + " failed" : "concepts ui ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
