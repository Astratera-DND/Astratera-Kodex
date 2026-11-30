/** To-do links (@ > Link a to-do, movable links), "/ New page…", middle click opens a new tab, tabs: reorder + drag out. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { seed } = require("../scripts/demo-workspace");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-links-")); const { pages } = seed(dir);
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 1000 } }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(600);
  const todos = () => page.evaluate(() => window.cx.refreshTodos().then(() => window.cx.todos));
  const settle = () => page.waitForTimeout(700);

  // ---- to-do data: list LA (groups gA, gB), list LB with two to-dos
  await page.evaluate(() => window.cx.todoOps([
    { op: "put", coll: "lists", value: { id: "LA", name: "Session prep", icon: "✅", color: "purple", groups: [{ id: "gA", name: "Music", kind: "music", order: 1 }, { id: "gB", name: "Zmaps", kind: "maps", order: 2 }] } },
    { op: "put", coll: "lists", value: { id: "LB", name: "Big projects", icon: "✅", color: "blue", groups: [] } },
    { op: "put", coll: "items", value: { id: "a1", list: "LA", group: "gA", text: "Find the bar jazz playlist", type: "task", order: 1 } },
    { op: "put", coll: "items", value: { id: "a2", list: "LA", group: "gA", text: "Record the engine hum", type: "task", order: 2 } },
    { op: "put", coll: "items", value: { id: "b1", list: "LB", group: null, text: "Zorbo statue painting", type: "task", order: 1 } },
    { op: "put", coll: "items", value: { id: "b2", list: "LB", group: null, text: "Quill bust sculpting", type: "task", order: 2 } },
  ])); await settle();
  await page.evaluate(() => window.codexApp.openPage("todo:LA")); await page.waitForSelector('.cx-td-addrow[data-cont="LA|gA"]'); await page.waitForTimeout(400);

  // ---- 1. @ in the add row of a group: "Link a to-do…" comes first
  await page.click('.cx-td-addrow[data-cont="LA|gA"] input'); await page.keyboard.type("@"); await page.waitForTimeout(300);
  const first = await page.$eval(".cx-menu .cx-menu-item", (n) => n.textContent);
  check("@ in a group's add row offers “Link a to-do…” first", /Link a to-do/.test(first), first);
  await page.keyboard.press("Enter"); await page.waitForSelector(".cx-tdm-todos"); await page.waitForTimeout(200);
  const rows = await page.$$eval(".cx-tdm-todo", (n) => n.map((x) => x.textContent));
  check("the picker lists to-dos with their list and kind", rows.some((t) => /Zorbo statue painting/.test(t) && /Big projects/.test(t)), rows.join("|"));
  check("to-dos already in this group are not offered", !rows.some((t) => /Find the bar jazz playlist/.test(t)), rows.join("|"));
  await page.keyboard.type("zorbo"); await page.waitForTimeout(200);
  check("the search narrows the list", (await page.$$(".cx-tdm-todo")).length === 1, "");
  await page.keyboard.press("Enter"); await settle();
  let T = await todos(); const b1 = T.items.find((i) => i.id === "b1");
  check("the to-do is linked into that group, at the end", b1.also && b1.also.length === 1 && b1.also[0].list === "LA" && b1.also[0].group === "gA" && Number.isFinite(b1.also[0].order) && b1.also[0].order > 2, JSON.stringify(b1.also));
  const refRows = await page.$$eval('.cx-td-group[data-g="gA"] .cx-td-row', (n) => n.map((x) => (x.dataset.ref ? "ref:" : "") + x.textContent.slice(0, 20)));
  check("it shows inside the group, after the group's own to-dos", refRows.length === 3 && /^ref:/.test(refRows[2]), refRows.join("|"));
  check("typing left no stray text behind", (await page.$$eval('.cx-td-addrow[data-cont="LA|gA"] input', (n) => n[0].value)) === "", "");

  // ---- 2. @ while editing a row: the link lands right after that row
  await page.keyboard.press("Escape"); await page.waitForTimeout(500);
  await page.click('.cx-td-row[data-id="a1"] .cx-td-text'); await page.waitForSelector(".cx-td-edit .ProseMirror"); await page.keyboard.press("End"); await page.keyboard.type(" @"); await page.waitForTimeout(400);
  const first2 = await page.$eval(".cx-menu .cx-menu-item", (n) => n.textContent);
  check("@ in a to-do being edited offers “Link a to-do…” too", /Link a to-do/.test(first2), first2);
  await page.keyboard.press("Enter"); await page.waitForSelector(".cx-tdm-todos"); await page.keyboard.type("quill"); await page.waitForTimeout(200); await page.keyboard.press("Enter"); await settle();
  await page.keyboard.press("Escape"); await page.waitForTimeout(400);
  T = await todos(); const b2 = T.items.find((i) => i.id === "b2");
  check("the second link is stored between the group's first and second own to-do", b2.also && b2.also[0].group === "gA" && b2.also[0].order > 1 && b2.also[0].order < 2, JSON.stringify(b2.also));
  const order2 = await page.$$eval('.cx-td-group[data-g="gA"] .cx-td-row', (n) => n.map((x) => x.dataset.id));
  check("and it is drawn there", order2.join(",") === "a1,b2,a2,b1", order2.join(","));

  // ---- 3. a link can be moved: menu › Move this link to… (another group)
  await page.hover('.cx-td-row[data-id="b1"][data-ref]'); await page.click('.cx-td-row[data-id="b1"][data-ref] [data-act=menu]');
  await page.click(".cx-menu-item >> text=Move this link to"); await page.waitForSelector(".cx-modal input"); await page.keyboard.type("zmaps"); await page.waitForTimeout(250); await page.keyboard.press("Enter"); await settle();
  T = await todos(); const b1m = T.items.find((i) => i.id === "b1");
  check("Move this link to… puts it in the other group", b1m.also.length === 1 && b1m.also[0].group === "gB", JSON.stringify(b1m.also));
  check("the to-do itself stayed in its list", b1m.list === "LB", "");
  check("the old group no longer shows it", !(await page.$('.cx-td-group[data-g="gA"] .cx-td-row[data-id="b1"]')) && !!(await page.$('.cx-td-group[data-g="gB"] .cx-td-row[data-id="b1"][data-ref]')), "");

  // ---- 3b. drag a link onto a row: it lands before it
  const grip = page.locator('.cx-td-group[data-g="gB"] .cx-td-row[data-id="b1"] .cx-td-grip'); const target = page.locator('.cx-td-row[data-id="a2"]');
  await grip.dragTo(target, { targetPosition: { x: 100, y: 3 } }); await settle();
  T = await todos(); const b1d = T.items.find((i) => i.id === "b1");
  const order3 = await page.$$eval('.cx-td-group[data-g="gA"] .cx-td-row', (n) => n.map((x) => x.dataset.id));
  check("dragging the link before a row moves just the link", b1d.also[0].group === "gA" && order3.join(",") === "a1,b2,b1,a2", order3.join(",") + " " + JSON.stringify(b1d.also));

  // ---- 4. "/ New page…"
  await page.evaluate((id) => window.codexApp.openPage(id), pages.mara.id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  await page.click(".cx-prose p >> nth=0"); await page.keyboard.press("End"); await page.keyboard.press("Enter"); await page.keyboard.type("/new page"); await page.waitForTimeout(300);
  check("/ menu has “New page…”", /New page/.test(await page.$eval(".cx-menu .cx-menu-item", (n) => n.textContent)), "");
  await page.keyboard.press("Enter"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Mara's old ship log"); await page.keyboard.press("Enter"); await page.waitForTimeout(900);
  const np = await page.evaluate(() => [...window.cx.pages.values()].find((p) => p.title === "Mara's old ship log"));
  check("the page exists and sits under the current page", np && np.parentId === pages.mara.id, JSON.stringify(np));
  check("a mention of it is in the text where the cursor was", (await page.$$eval(".cx-prose .cx-mention", (n) => n.some((x) => /ship log/.test(x.textContent)))) === true, "");
  check("the sidebar shows it under its parent", !!(await page.$(`.cx-node[data-id="${np.id}"]`)), "");

  // ---- 5. middle click on a mention = new tab
  const tabsBefore = await page.$$eval(".cx-tab", (n) => n.length);
  await page.click(".cx-prose .cx-mention >> text=ship log", { button: "middle" }); await page.waitForTimeout(600);
  const tabsAfter = await page.$$eval(".cx-tab", (n) => n.length);
  check("middle click on a link opens a new tab", tabsAfter === tabsBefore + 1, tabsBefore + " -> " + tabsAfter);
  check("and the page I was reading is still the first tab's page", (await page.$$eval(".cx-tab-title", (n) => n.map((x) => x.textContent))).some((t) => /ship log/.test(t)), "");
  // a link in the to-do list
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "items", value: { id: "m1", list: "LB", group: null, text: "See ⟦" + [...window.cx.pages.values()].find((p) => p.title === "Orlo the Fixer").id + "⟧", type: "task", order: 5 } }])); await settle();
  await page.evaluate(() => window.codexApp.openPage("todo:LB")); await page.waitForSelector(".cx-td-link"); await page.waitForTimeout(300);
  const t0 = await page.$$eval(".cx-tab", (n) => n.length); await page.click(".cx-td-link", { button: "middle" }); await page.waitForTimeout(500);
  check("middle click on a to-do's page link opens a new tab", (await page.$$eval(".cx-tab", (n) => n.length)) === t0 + 1, "");
  // sidebar item (own handler) must not open two tabs
  const t1 = await page.$$eval(".cx-tab", (n) => n.length); await page.click('.cx-node[data-id="' + pages.mara.id + '"]', { button: "middle" }); await page.waitForTimeout(500);
  check("middle click in the sidebar still opens exactly one new tab", (await page.$$eval(".cx-tab", (n) => n.length)) === t1 + 1, "");

  // ---- 6. tabs: reorder and drag out
  const titles = () => page.$$eval(".cx-tab-title", (n) => n.map((x) => x.textContent));
  const before = await titles();
  await page.evaluate(() => { const tabs = document.querySelectorAll(".cx-tab"); const dt = new DataTransfer(); tabs[0].dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt })); const last = tabs[tabs.length - 1]; const r = last.getBoundingClientRect(); last.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, clientX: r.right - 2, clientY: r.top + 5, dataTransfer: dt })); tabs[0].dispatchEvent(new DragEvent("dragend", { bubbles: true, screenX: r.right, screenY: r.top + 20, clientX: r.right, clientY: r.top + 5, dataTransfer: dt })); });
  await page.waitForTimeout(400); const after = await titles();
  check("dropping a tab on another tab reorders them", after.length === before.length && after[after.length - 1] === before[0] && after[0] === before[1], before.join("|") + " => " + after.join("|"));
  const popup = ctx.waitForEvent("page", { timeout: 4000 }).catch(() => null);
  const n0 = (await titles()).length;
  await page.evaluate(() => { const tabs = document.querySelectorAll(".cx-tab"); const dt = new DataTransfer(); tabs[1].dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt })); tabs[1].dispatchEvent(new DragEvent("dragend", { bubbles: true, screenX: 400, screenY: 600, clientX: 400, clientY: 600, dataTransfer: dt })); });
  const win2 = await popup; await page.waitForTimeout(500);
  check("dragging a tab out of the top bar opens it in another window", !!win2 && /win=\d+/.test(win2.url()), win2 ? win2.url() : "no window");
  check("…and removes it from this window", (await titles()).length === n0 - 1, "");
  if (win2) { await win2.waitForSelector(".cx-tab"); check("the new window shows just that tab", (await win2.$$(".cx-tab")).length === 1, ""); await win2.close(); }
  const n1 = (await titles()).length; const pop2 = ctx.waitForEvent("page", { timeout: 1500 }).catch(() => null);
  await page.evaluate(() => { const tabs = document.querySelectorAll(".cx-tab"); const dt = new DataTransfer(); const r = tabs[0].getBoundingClientRect(); tabs[0].dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt })); tabs[0].dispatchEvent(new DragEvent("dragend", { bubbles: true, screenX: r.left + 30, screenY: r.top + 10, clientX: r.left + 30, clientY: r.top + 10, dataTransfer: dt })); });
  check("a tab let go inside the bar does not open a window", !(await pop2) && (await titles()).length === n1, "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
