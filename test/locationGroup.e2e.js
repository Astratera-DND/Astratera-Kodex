/** Type pages: Group by "Location (nested)" as a tree (list / table / gallery stacks), folding that is remembered, and the Home tool "Tag by location". */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.SHOTS || "";
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-locgroup-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const sys = await mk({ title: "Sol", type: "system" }); const terra = await mk({ title: "Aldoria", type: "planet", placeParent: sys, placed: true });
  const main = await mk({ title: "Main Location", type: "location", placeParent: terra, placed: true, tags: [{ label: "Main Location" }, { label: "Hub" }] }); const sub = await mk({ title: "Sub Location", type: "location", placeParent: main, placed: true });
  const deep = await mk({ title: "Deep Room", type: "location", placeParent: sub, placed: true }); const other = await mk({ title: "Elsewhere", type: "location", placeParent: terra, placed: true });
  await mk({ title: "Bob", type: "npc", relations: [{ id: sub }] }); await mk({ title: "Ann", type: "npc", relations: [{ id: main }] }); await mk({ title: "Hermit", type: "npc" });
  await page.evaluate(() => window.cx.reloadPages());
  const places = await page.evaluate(() => [...window.cx.pages.values()].find((p) => p.title === "Bob").places.length); check("NPC meta carries its location", places === 1, places + "");
  const open = async (type, view, o = {}) => { await page.evaluate(([t, v, o]) => { window.cx.settings.typeViews = { ...(window.cx.settings.typeViews || {}), [t]: { view: v, groupBy: "location", opts: o } }; }, [type, view, o]); await page.evaluate(() => window.codexApp.openPage("home")); await page.waitForTimeout(150); await page.evaluate((t) => window.codexApp.openPage("type:" + t), type); await page.waitForSelector(".cx-loc-tools"); await page.waitForTimeout(250); };
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + ".png") }); };
  const names = (sel) => page.$$eval(sel, (n) => n.map((x) => x.textContent.replace(/\s+/g, " ").trim()));

  // ---- list: a tree. Aldoria is not on the page (a planet) -> a header; Main > Sub > Deep nest below it, Elsewhere beside Main
  await open("location", "list");
  const heads = await names(".cx-loc-head"); check("the planet that is not a Location page becomes a header", heads.length === 1 && /Aldoria/.test(heads[0]), heads.join("|"));
  const rows = await names(".cx-db-li-title"); check("pages are listed in tree order (Elsewhere, Main, Sub, Deep)", rows.join(",") === "Elsewhere,Main Location,Sub Location,Deep Room", rows.join(","));
  const depth = await page.$$eval(".cx-loc-line .cx-db-li", (n) => n.map((x) => { let d = 0; for (let e = x.closest(".cx-loc-kids"); e; e = e.parentElement && e.parentElement.closest(".cx-loc-kids")) d++; return d; }));
  check("they are nested one level per place", depth.join() === "1,1,2,3", depth.join());
  check("no location chip above the pages (only the header of the planet)", (await page.$$(".cx-db-group")).length === 0 || (await names(".cx-db-group")).every((t) => !/Main Location|Sub Location/.test(t)), "");
  const tagTexts = await names(".cx-db-li-right"); check("a tag that only repeats the place name is left out, other tags stay", tagTexts[1] === "Hub", tagTexts.join("|"));
  const col = await page.$$eval(".cx-loc-node", (n) => n.map((x) => x.getAttribute("style"))); check("every place has its own colour (never grey)", col.every((s) => /--b-(?!gray)[a-z]+/.test(s)) && new Set(col).size > 2, col.join("|"));
  await shot("list");
  // fold "Main Location": its sub places disappear, the state is remembered after a reload
  await page.click(`.cx-caret[data-gk="loc:${main}"]`); await page.waitForTimeout(150);
  check("folding Main Location hides Sub Location and Deep Room", (await names(".cx-db-li-title")).join(",") === "Elsewhere,Main Location", (await names(".cx-db-li-title")).join(","));
  await page.waitForTimeout(900); await page.reload(); await page.waitForFunction(() => window.cx && window.cx.pages.size); await page.evaluate((t) => window.codexApp.openPage("type:" + t), "location"); await page.waitForSelector(".cx-loc-tools"); await page.waitForTimeout(300);
  check("…and after a restart it is still folded", (await names(".cx-db-li-title")).join(",") === "Elsewhere,Main Location", (await names(".cx-db-li-title")).join(","));
  await page.click("[data-locall=expand]"); await page.waitForTimeout(150); check("Expand all opens everything again", (await names(".cx-db-li-title")).length === 4, "");
  await page.click("[data-locall=collapse]"); await page.waitForTimeout(150); check("Collapse all folds every place that has others inside (only the planet header is left)", (await names(".cx-db-li-title")).length === 0 && (await names(".cx-loc-head")).length === 1, (await names(".cx-db-li-title")).join(","));
  await page.click("[data-locall=expand]");

  // ---- table
  await open("location", "table"); const trs = await names(".cx-loc-table tbody tr"); check("table: the same tree, one row per place with a header row for the planet", trs.length === 5 && /Aldoria/.test(trs[0]) && /Elsewhere/.test(trs[1]) && /Deep Room/.test(trs[4]), trs.join("|"));
  const pads = await page.$$eval(".cx-loc-table td.cx-db-name", (n) => n.map((x) => parseInt(x.style.paddingLeft))); check("table: names are indented by depth", pads[1] < pads[2] && pads[2] < pads[3], pads.join());
  await shot("table");
  await page.click(".cx-loc-table .cx-caret[data-gk^='loc:']:nth-of-type(1)").catch(() => {});

  // ---- gallery: the grid stays, a place with places inside is a stack that unfolds step by step
  await open("location", "gallery", { unfolded: [] });
  check("gallery: cards stay in a grid (Elsewhere and the Main Location stack side by side)", (await page.$$(".cx-gsec > .cx-gallery > .cx-card, .cx-gsec > .cx-gallery > .cx-stack")).length === 2, "");
  check("a place with sub places is a stack with strips peeking out below it", (await page.$$(".cx-stack")).length === 1 && (await page.$$(".cx-stack-strips i")).length >= 1, "");
  await shot("gallery-folded");
  await page.click(".cx-stack-strips"); await page.waitForTimeout(200);
  check("clicking the strips unfolds one level: a panel with Main and a stack for Sub", (await page.$$(".cx-unfold")).length === 1 && (await page.$$(".cx-unfold .cx-stack")).length === 1, "");
  await shot("gallery-unfolded-1");
  await page.click(".cx-unfold .cx-stack-strips"); await page.waitForTimeout(200);
  check("a second click unfolds the next level (Deep Room)", (await page.$$(".cx-unfold .cx-unfold")).length === 1 && (await names(".cx-card-title")).includes("Deep Room"), (await names(".cx-card-title")).join());
  await shot("gallery-unfolded-2");
  await page.waitForTimeout(900); await page.reload(); await page.waitForFunction(() => window.cx && window.cx.pages.size); await page.evaluate((t) => window.codexApp.openPage("type:" + t), "location"); await page.waitForSelector(".cx-loc-tools"); await page.waitForTimeout(300);
  check("unfolded stacks are remembered after a restart", (await page.$$(".cx-unfold")).length === 2, "");
  await page.click("[data-locall=collapse]"); await page.waitForTimeout(150); check("Collapse all folds the stacks again", (await page.$$(".cx-unfold")).length === 0 && (await page.$$(".cx-stack")).length === 1, "");

  // ---- NPCs grouped by location: nested, foldable sections in all three views
  for (const v of ["list", "gallery", "table"]) {
    await open("npc", v); const hd = await names(".cx-loc-head"); check(`NPCs (${v}): sections Aldoria › Main Location › Sub Location, and "No location" for the hermit`, hd.length === 3 && /Aldoria/.test(hd[0]) && /Main Location/.test(hd[1]) && /Sub Location/.test(hd[2]) && /No location/.test(await page.textContent(".cx-db-group")), hd.join("|"));
  }
  await open("npc", "list"); await shot("npc-list");
  await page.click(".cx-loc-line.is-virtual .cx-caret"); await page.waitForTimeout(150); check("NPCs: folding Aldoria hides everything below it", (await page.$$(".cx-db-li-title")).length === 1, "");
  await page.click(".cx-loc-line.is-virtual .cx-caret"); await page.waitForTimeout(100);
  // plain groups are foldable too and remember it
  await page.evaluate(() => { window.cx.settings.typeViews.npc = { view: "list", groupBy: "tag", opts: {} }; }); await page.evaluate(() => window.codexApp.openPage("home")); await page.evaluate(() => window.codexApp.openPage("type:npc")); await page.waitForSelector(".cx-db-group.is-fold");
  await page.click(".cx-db-group.is-fold"); await page.waitForTimeout(150); check("tag groups fold as well", (await page.$$(".cx-db-li")).length === 0, "");
  const saved = await page.evaluate(() => (window.cx.settings.typeViews.npc.opts.collapsed || []).length); check("…and the folded state is part of the saved view", saved === 1, saved + "");

  // ---- tool: tag by location
  await page.evaluate(() => window.codexApp.openPage("home")); await page.waitForSelector("[data-tool=tagloc]"); await page.click("[data-tool=tagloc]");
  await page.waitForSelector(".cx-modal [data-apply]"); const txt = await page.textContent(".cx-modal");
  check("the tool previews tags (Aldoria for the places below it and the NPCs, Sol for the system)", /Aldoria\s*\d+/.test(txt) && /Sol\s*1/.test(txt), txt);
  await page.click(".cx-modal input[name=m][value=own]"); await page.waitForTimeout(400);
  const txt2 = await page.textContent(".cx-modal"); check("'own place' mode previews Sub Location / Main Location", /Sub Location/.test(txt2) && /Main Location/.test(txt2) && /Elsewhere/.test(txt2), txt2);
  await page.click(".cx-modal [data-apply]"); await page.waitForFunction(() => /tagged/.test(document.querySelector(".cx-modal").textContent));
  const tags = await page.evaluate(() => Object.fromEntries([...window.cx.pages.values()].map((p) => [p.title, (p.tags || []).map((t) => t.label)])));
  check("places and NPCs carry their location tag", tags["Sub Location"].includes("Sub Location") && tags["Bob"].includes("Sub Location") && tags["Ann"].includes("Main Location") && tags["Main Location"].includes("Main Location") && tags["Hermit"].length === 0, JSON.stringify(tags));
  const colors = await page.evaluate(() => window.cx.settings.tagColors || {}); await page.evaluate(() => window.cx.reloadPages());
  check("the new location tags got a colour (not grey)", ["Sub Location", "Main Location", "Elsewhere"].every((l) => (colors[l] || (window.cx.pages.size && "")) !== "gray"), JSON.stringify(colors));
  await page.click(".cx-modal [data-x]");
  await page.click("[data-tool=tagloc]"); await page.waitForSelector(".cx-modal input[name=m]"); await page.click(".cx-modal input[name=m][value=own]"); await page.waitForTimeout(500);
  check("running the tool again finds nothing more to do", /Nothing to do/.test(await page.textContent(".cx-modal")), await page.textContent(".cx-modal"));
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  if (failed) { console.log("\n" + failed + " location-group check(s) FAILED"); process.exit(1); }
  console.log("\nall location-group checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
