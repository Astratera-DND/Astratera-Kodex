/** Pinned to-do note: pin a list / group from its menu, chip in the top bar, unfold (click / Alt+P), add, tick, edit, Esc folds, unpin, only one at a time. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-pin-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 850 } }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(800);
  const T = () => page.evaluate(() => JSON.parse(JSON.stringify(window.cx.todos)));
  const settle = () => page.waitForTimeout(350);
  await page.evaluate(() => window.cx.todoOps([
    { op: "put", coll: "lists", value: { id: "l1", name: "Session notes", groups: [{ id: "g1", name: "Remember", parent: null, order: 1 }, { id: "g2", name: "NPCs", parent: null, order: 2 }] } },
    { op: "put", coll: "lists", value: { id: "l2", name: "Other", groups: [] } },
    { op: "put", coll: "items", value: { id: "a1", list: "l1", group: "g1", text: "The duke owes a favour", type: "task" } },
    { op: "put", coll: "items", value: { id: "a2", list: "l1", group: "g2", text: "Mira has a scar", type: "task" } },
    { op: "put", coll: "items", value: { id: "a3", list: "l2", group: null, text: "Unrelated", type: "task" } }])); await settle();
  check("nothing pinned: no chip", await page.$eval("#btn-pin", (e) => e.hidden), "");
  await page.keyboard.press("Alt+p"); await settle();
  check("Alt+P without a pin does not open a panel", await page.$eval(".cx-pinpanel", (e) => e.hidden), "");

  // pin the group "Remember" through the pin API (the menu entry calls the same)
  await page.evaluate(() => window.cx.todoPin.pin("l1", "g1")); await settle();
  check("the chip shows the pinned group with its open count and newest item", await page.$eval("#btn-pin", (e) => !e.hidden && /Remember/.test(e.textContent) && /1/.test(e.textContent) && /duke/.test(e.textContent)), await page.textContent("#btn-pin"));
  check("the pin survives in the browser", await page.evaluate(() => JSON.parse(localStorage.getItem("cx.todo.pin")).group === "g1"), "");
  await page.click("#btn-pin"); await page.waitForSelector(".cx-pinpanel:not([hidden])"); await settle();
  let rows = await page.$$eval(".cx-pin-row", (r) => r.map((x) => x.textContent));
  check("the panel shows only the pinned group", rows.length === 1 && /duke/.test(rows[0]), JSON.stringify(rows));
  // add with Enter, a second one with Shift+Enter (two lines) and priority
  await page.keyboard.type("Harbour is guarded at night"); await page.keyboard.press("Enter"); await settle();
  let t = await T(); let n = t.items.find((i) => i.text === "Harbour is guarded at night");
  check("Enter adds to the pinned group", n && n.list === "l1" && n.group === "g1", JSON.stringify(n));
  await page.keyboard.type("Line one"); await page.keyboard.press("Shift+Enter"); await page.keyboard.type("Line two !!"); await page.keyboard.press("Enter"); await settle();
  t = await T(); n = t.items.find((i) => /Line one/.test(i.text));
  check("Shift+Enter makes a second line, !! raises priority", n && /Line two/.test(n.text) && n.prio === 2 && !/!/.test(n.text), JSON.stringify(n));
  check("the prio item is shown first", /Line one/.test((await page.$$eval(".cx-pin-row", (r) => r.map((x) => x.textContent)))[0]), "");
  // tick
  await page.click('.cx-pin-row[data-id="a1"] [data-act="chk"]'); await settle();
  check("ticking marks it done and it leaves the list", (await T()).items.find((i) => i.id === "a1").done === true && !(await page.$('.cx-pin-row[data-id="a1"]')), "");
  // edit in place
  await page.click('.cx-pin-row:has-text("Harbour") .cx-pin-text', { position: { x: 4, y: 6 } }); await page.waitForSelector(".cx-pin-edit .ProseMirror");
  await page.keyboard.press("End"); await page.keyboard.type(" (patrols)"); await page.keyboard.press("Enter"); await settle();
  check("clicking an item edits it in place", (await T()).items.some((i) => i.text === "Harbour is guarded at night (patrols)"), JSON.stringify((await T()).items.map((i) => i.text)));
  // clicking elsewhere does NOT fold it; the chip does
  await page.mouse.click(700, 600); await settle();
  check("a click outside leaves the unfolded panel open", !(await page.$eval(".cx-pinpanel", (e) => e.hidden)), "");
  await page.click("#btn-pin"); await settle();
  check("a click on the chip folds it", await page.$eval(".cx-pinpanel", (e) => e.hidden), "");
  await page.click("#btn-pin"); await page.waitForSelector(".cx-pinpanel:not([hidden])"); await settle();
  // Esc folds
  await page.click(".cx-pin-ed .ProseMirror"); await page.keyboard.press("Escape"); await settle();
  check("Esc folds the panel", await page.$eval(".cx-pinpanel", (e) => e.hidden), "");
  await page.keyboard.press("Alt+p"); await page.waitForSelector(".cx-pinpanel:not([hidden])");
  check("Alt+P unfolds it again with the add box focused", await page.evaluate(() => !!document.activeElement.closest(".cx-pin-ed")), "");
  await page.keyboard.press("Alt+p"); await settle();
  check("Alt+P in the add box folds it", await page.$eval(".cx-pinpanel", (e) => e.hidden), "");

  // pinning a whole list shows its groups; only one at a time
  await page.evaluate(() => window.cx.todoPin.pin("l1", null)); await settle(); await page.click("#btn-pin"); await settle();
  const heads = await page.$$eval(".cx-pin-sech", (h) => h.map((x) => x.textContent));
  check("a pinned list shows its groups as sections", heads.includes("Remember") && heads.includes("NPCs"), JSON.stringify(heads));
  check("only one pin at a time (the group pin was replaced)", await page.evaluate(() => JSON.parse(localStorage.getItem("cx.todo.pin")).group === null), "");
  await page.keyboard.press("Escape"); await settle();
  check("Esc folds", await page.$eval(".cx-pinpanel", (e) => e.hidden), "");
  // menu entries
  await page.evaluate(() => document.querySelector('[data-nav="todo"]').click()); await page.waitForSelector(".cx-td-rl"); await settle();
  await page.evaluate(() => window.cx.todoPin.unpin()); await settle();
  check("unpin removes the chip", await page.$eval("#btn-pin", (e) => e.hidden) && (await page.evaluate(() => localStorage.getItem("cx.todo.pin"))) === null, "");
  await page.click('.cx-td-rl:has-text("Other")'); await page.waitForSelector('[data-act="lmenu"]'); await page.click('[data-act="lmenu"]'); await page.waitForSelector(".cx-menu >> text=Rename");
  const pinItem = await page.$('.cx-menu >> text=Pin to the top bar');
  if (pinItem) { await pinItem.click(); await settle(); check("the list menu pins it to the top bar", await page.evaluate(() => JSON.parse(localStorage.getItem("cx.todo.pin")).list === "l2"), ""); }
  else check("the list menu offers 'Pin to the top bar'", false, "menu entry not found");
  await page.click('[data-act="lmenu"]'); await page.waitForSelector(".cx-menu >> text=Rename");
  check("a pinned list's menu offers Unpin", !!(await page.$(".cx-menu >> text=Unpin from the top bar")), ""); await page.keyboard.press("Escape");
  // a deleted pinned list drops the chip
  await page.evaluate(() => window.cx.todoOps([{ op: "del", coll: "lists", id: "l2" }])); await settle();
  check("a deleted list takes its chip away", await page.$eval("#btn-pin", (e) => e.hidden), "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\ntodoPin ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
