/** Sidebar: drag & drop to reorder / nest, multi-select (Ctrl, Shift, Esc, Delete), "Move to…", and type-folder creation. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sbmove-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const A = await mk({ title: "Alpha", order: 10 }), B = await mk({ title: "Bravo", order: 20 }), C = await mk({ title: "Charlie", order: 30 }), D = await mk({ title: "Delta", order: 40 }), E = await mk({ title: "Echo", order: 50 });
  const A1 = await mk({ title: "Alpha child", parentId: A, order: 1 });
  const reload = async () => { await page.evaluate(() => window.cx.reloadPages()); await page.waitForTimeout(250); };
  const info = (id) => page.evaluate((id) => { const m = window.cx.pages.get(id); return { parent: m.parentId || null, order: m.order }; }, id);
  const rootOrder = () => page.evaluate(() => window.cx.children(null).filter((p) => !p.typeGroup).map((p) => p.title));
  const row = (id) => `#sidebar .cx-node[data-id="${id}"]`;
  await reload();
  check("sidebar rows are draggable", await page.getAttribute(row(B), "draggable") === "true", "");

  // nest: drop Bravo onto the middle of Alpha
  await page.dragAndDrop(row(B), row(A)); await page.waitForTimeout(500);
  check("dropping on the middle of a row nests the page", (await info(B)).parent === A, JSON.stringify(await info(B)));
  check("…and the target opens to show it", await page.$(row(B)) !== null, "");
  // reorder: Charlie above Alpha (top edge)
  await page.dragAndDrop(row(C), row(A), { targetPosition: { x: 80, y: 2 } }); await page.waitForTimeout(500);
  const ro = await rootOrder(); check("dropping on the top edge puts the page before it", ro.indexOf("Charlie") >= 0 && ro.indexOf("Charlie") < ro.indexOf("Alpha"), ro.join());
  // below Echo = end
  await page.dragAndDrop(row(D), row(E), { targetPosition: { x: 80, y: 25 } }); await page.waitForTimeout(500);
  const ro2 = await rootOrder(); check("dropping on the bottom edge puts the page after it", ro2.indexOf("Delta") === ro2.indexOf("Echo") + 1, ro2.join());
  // cycle: Alpha into its own child is refused (no change)
  const before = await info(A);
  await page.dragAndDrop(row(A), row(A1)); await page.waitForTimeout(400);
  check("a page cannot be dropped into its own sub page", JSON.stringify(await info(A)) === JSON.stringify(before), JSON.stringify(await info(A)));
  // nested page back to top level by dropping into the empty area of the tree
  await page.evaluate(() => { document.querySelector("#sidebar .cx-tree").style.minHeight = "200px"; });
  const tb = await (await page.$("#sidebar .cx-tree")).boundingBox();
  await page.dragAndDrop(row(B), "#sidebar .cx-tree", { targetPosition: { x: 60, y: tb.height > 150 ? tb.height - 20 : 100 } }); await page.waitForTimeout(500);
  check("dropping into the empty tree area moves it to the top level", (await info(B)).parent === null, JSON.stringify(await info(B)));

  // multi-select
  await page.click(row(A), { modifiers: ["Control"] }); await page.click(row(E), { modifiers: ["Control"] });
  check("Ctrl-click selects several pages without opening one", await page.$$eval("#sidebar .cx-node.is-selected", (n) => n.length) === 2, "");
  await page.click(row(C), { modifiers: ["Shift"] }); // range from E to C
  const nSel = await page.$$eval("#sidebar .cx-node.is-selected", (n) => n.length); check("Shift-click selects a range", nSel >= 3, String(nSel));
  await page.keyboard.press("Escape"); check("Esc clears the selection", await page.$$eval("#sidebar .cx-node.is-selected", (n) => n.length) === 0, "");
  await page.click(row(A), { modifiers: ["Control"] }); await page.click(row(C), { modifiers: ["Control"] });
  await page.dragAndDrop(row(A), row(D)); await page.waitForTimeout(600);
  check("dragging one of the selected pages moves them all", (await info(A)).parent === D && (await info(C)).parent === D, JSON.stringify([await info(A), await info(C)]));
  // Move to… for a multi selection
  await page.click(row(E), { modifiers: ["Control"] }); await page.click(row(B), { modifiers: ["Control"] });
  await page.click(row(E), { button: "right" }); await page.waitForSelector(".cx-at-menu");
  check("the multi-select context menu names the selection", /2 pages selected/.test(await page.textContent(".cx-at-menu")), await page.textContent(".cx-at-menu"));
  await page.click(".cx-at-menu >> text=Move to…"); await page.waitForSelector(".cx-picker");
  const listed = await page.$$eval(".cx-picker-item .cx-picker-title", (n) => n.map((x) => x.textContent));
  check("the picker offers the top level and hides the moved pages", listed.includes("Top level (no parent)") && !listed.includes("Echo") && !listed.includes("Bravo") && listed.includes("Delta"), listed.join());
  await page.fill(".cx-picker input", "Charlie"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
  check("Move to… nests both pages under the chosen page", (await info(E)).parent === C && (await info(B)).parent === C, JSON.stringify([await info(E), await info(B)]));
  // single page Move to…
  await page.click(row(C), { button: "right" }); await page.waitForSelector(".cx-at-menu"); await page.click(".cx-at-menu >> text=Move to…"); await page.waitForSelector(".cx-picker");
  const listed2 = await page.$$eval(".cx-picker-item .cx-picker-title", (n) => n.map((x) => x.textContent)); check("a page cannot be moved into its own sub pages (not offered)", !listed2.includes("Echo") && !listed2.includes("Charlie"), listed2.join());
  await page.keyboard.press("Escape");

  // Delete with a multi selection
  await reload(); const kids = await page.evaluate((c) => window.cx.children(c).map((p) => p.id), C);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  for (const id of kids) { if (!(await page.$(row(id)))) { await page.click(row(C) + " [data-caret]"); } }
  for (const id of kids) await page.click(row(id), { modifiers: ["Control"] });
  await page.keyboard.press("Delete"); await page.waitForSelector(".cx-modal-wrap");
  check("Delete asks once for the whole selection", /2 pages/.test(await page.textContent(".cx-modal-wrap")), await page.textContent(".cx-modal-wrap"));
  await page.click(".cx-modal-wrap .cx-btn-danger, .cx-modal-wrap button:has-text('Move to Trash')"); await page.waitForTimeout(900);
  check("…and moves them all to the Trash", await page.evaluate((ids) => ids.every((id) => !window.cx.pages.has(id)), kids), "");

  // new pages from the type "+" and from cards land in the type folders
  await mk({ title: "Loose place", type: "location" }); await reload();
  await page.click('#sidebar [data-type-add="location"]'); await page.waitForTimeout(900);
  const inFolder = await page.evaluate(() => { const g = [...window.cx.pages.values()].find((p) => p.typeGroup === "location"); const ch = g ? window.cx.children(g.id) : []; return { g: !!g, n: ch.length, types: ch.map((c) => c.type) }; });
  check("a new Location lands inside the Locations folder", inFolder.g && inFolder.n >= 1 && inFolder.types.every((t) => t === "location"), JSON.stringify(inFolder));

  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nsidebar move ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
