/** Ctrl+Shift+0-8 combine: a toggle / list item / to-do can have a heading look, a toggle can have a checkbox, and turning a line into something else keeps what it already is. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-combo-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const id = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Combos", type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; });
  await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const start = async (content) => { await page.evaluate((d) => { const ed = window.codexApp.view.editor; ed.commands.setContent({ type: "doc", content: d }, true); let p = -1; ed.state.doc.descendants((n, pos) => { if (p < 0 && n.isText && n.text === "x") p = pos + 1; }); ed.commands.focus(); ed.commands.setTextSelection(p); }, content); await page.waitForTimeout(150); };
  const shape = () => page.evaluate(() => { const w = (n) => (n.isText ? n.text : n.type.name + (n.attrs.level ? "#" + n.attrs.level : "") + (n.attrs.check != null ? "{c=" + n.attrs.check + "}" : "") + (n.type.name === "taskItem" ? "{" + n.attrs.checked + "}" : "") + "[" + n.content.content.map(w).join(",") + "]"); return window.codexApp.view.editor.state.doc.content.content.map(w).join(" "); });
  const press = async (...ks) => { for (const k of ks) { await page.keyboard.press("Control+Shift+Digit" + k); await page.waitForTimeout(120); } };
  const toggle = (attrs, ...body) => ({ type: "toggle", attrs: { open: true, level: 0, ...attrs }, content: [P("x"), ...body] });
  const eq = async (name, want) => { const g = await shape(); check(name, g === want, g + "  (wanted " + want + ")"); };

  // heading look on a toggle keeps the toggle
  await start([toggle({}, P("body"))]); await press(2); await eq("toggle + heading 2 stays a toggle with level 2", "toggle#2[paragraph[x],paragraph[body]]");
  await press(0); await eq("Ctrl+Shift+0 first takes the heading look away", "toggle[paragraph[x],paragraph[body]]");
  await press(0); await eq("…and the second turns it into plain text", "paragraph[x] paragraph[body]");
  // a plain toggle has no box (the box only shows when asked for)
  await start([toggle({}, P("body"))]); check("a plain toggle shows no checkbox", !(await page.isVisible(".cx-toggle-check")), "");
  // a bullet under / inside a to-do keeps its bullet
  await start([{ type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [P("x"), { type: "bulletList", content: [{ type: "listItem", content: [P("nested")] }] }] }] }, { type: "bulletList", content: [{ type: "listItem", content: [P("below")] }] }]);
  const marks = await page.$$eval(".cx-prose li", (l) => l.map((e) => getComputedStyle(e).display + "/" + getComputedStyle(e).listStyleType));
  check("a bullet nested in a to-do is still a list item with a marker", marks[1] && marks[1].startsWith("list-item/") && !marks[1].endsWith("/none"), marks.join(" "));
  check("a bullet right after a to-do is still a list item with a marker", marks[2] && marks[2].startsWith("list-item/") && !marks[2].endsWith("/none"), marks.join(" "));
  // checkbox on a toggle
  await start([toggle({}, P("body"))]); await press(4); await eq("toggle + to-do = checkbox in the title", "toggle{c=false}[paragraph[x],paragraph[body]]");
  check("the box is shown in front of the title", await page.isVisible(".cx-toggle-check"), "");
  await page.click(".cx-toggle-check"); await page.waitForTimeout(150); await eq("clicking the box ticks it", "toggle{c=true}[paragraph[x],paragraph[body]]");
  check("a ticked title is struck through", /line-through/.test(await page.$eval(".cx-toggle-content > p:first-child", (e) => getComputedStyle(e).textDecorationLine)), "");
  await press(4); await eq("pressing it again removes the box", "toggle[paragraph[x],paragraph[body]]");
  await press(1, 4); await eq("heading look + checkbox together", "toggle#1{c=false}[paragraph[x],paragraph[body]]");
  await press(7); await eq("turning the toggle off keeps heading + box (as a heading to-do)", "taskList[taskItem#1{false}[paragraph[x]]] paragraph[body]");
  await press(7); await eq("…and back into a toggle keeps them", "toggle#1{c=false}[paragraph[x]] paragraph[body]");
  // typing [] in a toggle title
  await start([toggle({}, P("body"))]); await page.keyboard.press("Home"); await page.keyboard.type("[] "); await page.waitForTimeout(150); await eq("typing “[] ” at the start of a toggle title makes the box", "toggle{c=false}[paragraph[x],paragraph[body]]");
  // heading <-> list items keep the look
  await start([{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "x" }] }]); await press(5); await eq("heading 2 + bullet = bullet with heading look", "bulletList[listItem#2[paragraph[x]]]");
  check("the item is drawn big", (await page.$eval(".cx-prose li > p", (e) => parseFloat(getComputedStyle(e).fontSize))) > 20, "");
  await press(4); await eq("…+ to-do = to-do with heading look", "taskList[taskItem#2{false}[paragraph[x]]]");
  check("the to-do item shows the look too (data-level on the item)", (await page.$$('ul[data-type="taskList"] li[data-level="2"]')).length === 1, "");
  await press(6); await eq("…+ numbered list", "orderedList[listItem#2[paragraph[x]]]");
  await press(6); await eq("numbered list off gives the heading back", "heading#2[x]");
  await press(4, 3); await eq("to-do, then heading 3 changes the item's look", "taskList[taskItem#3{false}[paragraph[x]]]");
  await press(0); await eq("Ctrl+Shift+0 on it takes the look away first", "taskList[taskItem{false}[paragraph[x]]]");
  // Enter after a heading-looking item gives a normal item
  await start([{ type: "bulletList", content: [{ type: "listItem", attrs: { level: 1 }, content: [P("x")] }] }]); await page.keyboard.press("End"); await page.keyboard.press("Enter"); await page.keyboard.type("y"); await page.waitForTimeout(150);
  await eq("Enter after a big item makes a normal item", "bulletList[listItem#1[paragraph[x]],listItem[paragraph[y]]]");
  // things that cannot be combined do nothing to the toggle
  await start([toggle({}, P("body"))]); await press(5); await eq("a toggle title cannot be a bullet: nothing is torn apart", "toggle[paragraph[x],paragraph[body]]");
  await press(8); await eq("…nor code", "toggle[paragraph[x],paragraph[body]]");
  // several lines at once
  await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.commands.setContent({ type: "doc", content: [{ type: "bulletList", content: ["a", "b", "c"].map((t) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: t }] }] })) }] }, true); ed.commands.focus(); ed.commands.setTextSelection({ from: 3, to: ed.state.doc.content.size - 3 }); });
  await press(3); await eq("a selection of items all get the look", "bulletList[listItem#3[paragraph[a]],listItem#3[paragraph[b]],listItem#3[paragraph[c]]]");
  // saved + reloaded
  await start([toggle({ level: 2, check: true }, P("body")), { type: "bulletList", content: [{ type: "listItem", attrs: { level: 1 }, content: [P("item")] }] }]);
  const html = await page.evaluate(() => window.codexApp.view.editor.getHTML()); await page.evaluate((h) => window.codexApp.view.editor.commands.setContent(h, true), html); await page.waitForTimeout(150);
  await eq("copy as HTML and back keeps check and level", "toggle#2{c=true}[paragraph[x],paragraph[body]] bulletList[listItem#1[paragraph[item]]]");
  // page checkboxes: a toggle box counts like a to-do (panel “Checkboxes in pages”)
  await page.waitForTimeout(1200);
  const tasks = await page.evaluate(async (i) => (await (await fetch("/api/todos/pagetasks")).json()), id);
  const mine = JSON.stringify(tasks); check("the toggle's box is listed as a page checkbox", /x/.test(mine) && /"checked":true/.test(mine), mine.slice(0, 300));
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? "\n" + failed + " failed" : "all passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
