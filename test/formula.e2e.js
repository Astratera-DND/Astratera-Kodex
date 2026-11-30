/** Formula element: make a formula (autocomplete, variables), put it in the text, type numbers (live result), two elements share one formula, edit it everywhere, works in read mode. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-fx-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, locale: "en-US" }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const id = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Journey", type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Rest: " }] }, { type: "paragraph" }] } }; await window.cxApi.createPage(pg); await window.cx.reloadPages(); window.codexApp.openPage(pg.id); return pg.id; });
  await page.waitForFunction((i) => window.codexApp.view && window.codexApp.view.id === i && window.codexApp.view.editor, id); await page.waitForTimeout(500);
  const nodes = () => page.evaluate(() => { const o = []; window.codexApp.view.editor.state.doc.descendants((n) => { if (n.type.name === "formula") o.push(n.attrs); }); return o; });
  // ---- make a formula through the slash menu
  await page.evaluate(() => { const e = window.codexApp.view.editor; e.commands.focus("start"); e.commands.setTextSelection(e.state.doc.content.size - 1); });
  await page.keyboard.type("/formula"); await page.waitForTimeout(400); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-fx-pick .cx-picker-it");
  check("the picker offers a new formula", (await page.$eval(".cx-fx-pick .cx-picker-it", (e) => e.textContent)).includes("New formula"), "");
  await page.keyboard.press("Enter"); await page.waitForSelector(".cx-fx-dlg"); await page.fill('.cx-fx-dlg [name="name"]', "Rest days");
  await page.click(".cx-fx-expr"); await page.keyboard.type("8 + RF + Etappenzahl -4"); await page.waitForTimeout(200);
  check("unknown names are reported", /not variables yet/.test(await page.textContent(".cx-fx-status")), await page.textContent(".cx-fx-status"));
  check("…with quick-add buttons", (await page.$$(".cx-fx-found [data-addvar]")).length === 2, "");
  check("Save is off while the formula is not complete", await page.$eval('[data-act="save"]', (b) => b.disabled), "");
  await page.click('[data-addvar="RF"]'); await page.click('[data-addvar="Etappenzahl"]'); await page.waitForTimeout(200);
  check("with both variables the result shows (defaults 0)", /= 4/.test((await page.textContent(".cx-fx-status")).replace(/\s+/g, " ")), await page.textContent(".cx-fx-status"));
  // autocomplete
  await page.fill(".cx-fx-expr", ""); await page.click(".cx-fx-expr"); await page.keyboard.type("8 + ma"); await page.waitForTimeout(200);
  const ac = await page.$$eval(".cx-fx-ac .cx-fx-ac-it b", (n) => n.map((x) => x.textContent)); check("typing “ma” suggests max( )", ac.includes("max( )"), JSON.stringify(ac));
  await page.keyboard.press("Tab"); await page.waitForTimeout(150); check("Tab takes it (with the bracket)", (await page.inputValue(".cx-fx-expr")) === "8 + max(", await page.inputValue(".cx-fx-expr"));
  const ac2 = await page.$$eval(".cx-fx-ac .cx-fx-ac-it b", (n) => n.map((x) => x.textContent)); check("after max( the variables are offered", ac2.includes("RF") && ac2.includes("Etappenzahl"), JSON.stringify(ac2));
  await page.keyboard.press("Escape"); check("Esc closes only the list, not the dialog", (await page.$$(".cx-fx-dlg")).length === 1, "");
  await page.fill(".cx-fx-expr", "8 + RF + Etappenzahl -4"); await page.click('[data-act="save"]'); await page.waitForSelector(".cx-fx", { timeout: 5000 }); await page.waitForTimeout(400);
  let n = await nodes(); check("the element is in the text with its defaults", n.length === 1 && n[0].values.RF === 0 && /Rest days: 4/.test(n[0].text), JSON.stringify(n));
  check("it shows both number boxes and the result", (await page.$$(".cx-fx input[data-v]")).length === 2 && (await page.textContent(".cx-fx-out")) === "4", await page.textContent(".cx-fx-out"));
  // ---- numbers, live
  await page.fill('.cx-fx input[data-v="RF"]', "2"); await page.fill('.cx-fx input[data-v="Etappenzahl"]', "5"); check("typing calculates at once", (await page.textContent(".cx-fx-out")) === "11", await page.textContent(".cx-fx-out")); await page.waitForTimeout(700);
  n = await nodes(); check("…and the numbers are saved in the element", n[0].values.RF === 2 && n[0].values.Etappenzahl === 5 && /Rest days: 11/.test(n[0].text), JSON.stringify(n));
  await page.fill('.cx-fx input[data-v="RF"]', "2,5"); check("a comma works as decimal sign", (await page.textContent(".cx-fx-out")) === "11.5", await page.textContent(".cx-fx-out"));
  await page.focus('.cx-fx input[data-v="RF"]'); await page.keyboard.press("ArrowUp"); check("↑ adds one", (await page.textContent(".cx-fx-out")) === "12.5", await page.textContent(".cx-fx-out")); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  // ---- a second element with the same formula
  await page.evaluate(() => { const e = window.codexApp.view.editor; e.commands.focus("end"); }); await page.keyboard.type("/formula"); await page.waitForTimeout(400); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-fx-pick .cx-picker-it");
  const names = await page.$$eval(".cx-fx-pick .cx-picker-it .cx-picker-t", (x) => x.map((y) => y.textContent)); check("the saved formula is in the list", names.some((t) => t === "Rest days"), JSON.stringify(names));
  await page.click('.cx-fx-pick .cx-picker-it:has-text("Rest days")'); await page.waitForFunction(() => document.querySelectorAll(".cx-fx").length === 2); await page.waitForTimeout(300);
  n = await nodes(); check("two elements use one formula", n.length === 2 && n[0].formulaId === n[1].formulaId, JSON.stringify(n));
  const outs = await page.$$eval(".cx-fx-out", (x) => x.map((y) => y.textContent)); check("each has its own numbers", outs[0] === "12.5" && outs[1] === "4", JSON.stringify(outs));
  // ---- edit the formula: both follow
  await page.click(".cx-fx .cx-fx-name"); await page.waitForSelector(".cx-at-menu"); await page.click('.cx-at-menu :text("Edit formula")'); await page.waitForSelector(".cx-fx-dlg");
  await page.fill(".cx-fx-expr", "RF * Etappenzahl"); await page.waitForTimeout(150); await page.click('[data-act="save"]'); await page.waitForTimeout(500);
  const outs2 = await page.$$eval(".cx-fx-out", (x) => x.map((y) => y.textContent)); check("editing the formula changes every element that uses it", outs2[0] === "17.5" && outs2[1] === "0", JSON.stringify(outs2));
  // ---- clause + implicit multiplication
  const d = await page.evaluate(async () => { const a = await window.cx.saveFormula({ name: "Drift", expr: "DriftDays ÷ 3 , maximal 5", vars: [{ name: "DriftDays", def: 3 }] }); const c = await window.cx.saveFormula({ name: "Cap", expr: "max(3 (Etappen - 4))", vars: [{ name: "Etappen", def: 6 }] }); return [a.id, c.id]; });
  await page.evaluate(([a, c]) => { const e = window.codexApp.view.editor; e.chain().focus("end").insertContent([{ type: "formula", attrs: { formulaId: a, values: {}, text: "" } }, { type: "text", text: " " }, { type: "formula", attrs: { formulaId: c, values: {}, text: "" } }]).run(); }, d);
  await page.waitForFunction(() => document.querySelectorAll(".cx-fx").length === 4); await page.waitForTimeout(300);
  let o4 = await page.$$eval(".cx-fx-out", (x) => x.map((y) => y.textContent)); check("defaults count when the boxes are empty", o4[2] === "1" && o4[3] === "6", JSON.stringify(o4));
  await page.fill('.cx-fx input[data-v="DriftDays"]', "30"); check("“DriftDays ÷ 3, maximal 5” caps at 5", (await page.$$eval(".cx-fx-out", (x) => x[2].textContent)) === "5", "");
  await page.fill('.cx-fx input[data-v="DriftDays"]', "9"); check("…and 9 days gives 3", (await page.$$eval(".cx-fx-out", (x) => x[2].textContent)) === "3", "");
  await page.fill('.cx-fx input[data-v="DriftDays"]', ""); check("an empty box falls back to the default", (await page.$$eval(".cx-fx-out", (x) => x[2].textContent)) === "1", "");
  // ---- change which formula an element uses
  await page.click(".cx-fx >> nth=3 >> .cx-fx-name"); await page.waitForSelector(".cx-at-menu"); await page.click('.cx-at-menu :text("another formula")'); await page.waitForSelector(".cx-fx-pick .cx-picker-it"); await page.click('.cx-fx-pick .cx-picker-it:has-text("Rest days")'); await page.waitForTimeout(500);
  n = await nodes(); check("an element can be pointed at another formula", n[3].formulaId === n[0].formulaId, JSON.stringify(n[3]));
  // ---- remove
  await page.click(".cx-fx >> nth=3 >> .cx-fx-name"); await page.waitForSelector(".cx-at-menu"); await page.click('.cx-at-menu :text("Remove")'); await page.waitForTimeout(400); check("Remove takes the element out", (await nodes()).length === 3, "");
  // ---- read mode: the numbers are still editable and kept
  await page.click("#btn-read"); await page.waitForTimeout(300); await page.fill('.cx-fx input[data-v="DriftDays"]', "12"); check("read mode: numbers can still be typed", (await page.$$eval(".cx-fx-out", (x) => x[2].textContent)) === "4", ""); await page.keyboard.press("Enter"); await page.waitForTimeout(800);
  n = await nodes(); check("…and are kept", n[2].values.DriftDays === 12, JSON.stringify(n[2])); await page.click("#btn-read"); await page.waitForTimeout(300);
  // ---- saved
  await page.waitForTimeout(1200); const saved = await page.evaluate(async (i) => { const r = await (await fetch("/api/page/" + i)).json(); const w = await (await fetch("/api/workspace")).json(); return { doc: JSON.stringify(r.doc), fx: (w.settings.formulas || []).map((f) => f.name) }; }, id);
  check("the formulas are saved with the workspace", saved.fx.length === 3 && saved.fx.includes("Drift"), JSON.stringify(saved.fx)); check("the page keeps its elements", (saved.doc.match(/"type":"formula"/g) || []).length === 3, saved.doc.slice(0, 200));
  const found = await page.evaluate(async () => (await (await fetch("/api/search?q=" + encodeURIComponent("Rest days"))).json()));
  check("the result text is searchable", JSON.stringify(found).includes("Journey"), JSON.stringify(found).slice(0, 200));
  // ---- a formula with a dropdown: every choice has its own formula
  await page.evaluate(() => { const e = window.codexApp.view.editor; e.chain().focus("end").insertContent({ type: "paragraph" }).run(); }); await page.waitForTimeout(300); await page.keyboard.type("/formula"); await page.waitForSelector(".cx-slash, .cx-menu, .cx-at-menu", { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(800); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-fx-pick .cx-picker-it"); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-fx-dlg");
  await page.fill('.cx-fx-dlg [name="name"]', "Travel days"); await page.check('.cx-fx-dlg [name="usesel"]'); await page.waitForTimeout(150);
  check("the single formula field hides when the dropdown is on", !(await page.isVisible(".cx-fx-single")) && (await page.$$(".cx-fx-opt")).length === 2, "");
  await page.fill('.cx-fx-dlg [name="sellabel"]', "Terrain");
  await page.fill('.cx-fx-opt[data-i="0"] [data-f="oname"]', "Road"); await page.click('.cx-fx-opt[data-i="0"] [data-f="oexpr"]'); await page.keyboard.type("Distance ÷ 30"); await page.waitForTimeout(200);
  check("an unknown name in a choice is reported and Save stays off", /not a variable yet/.test(await page.textContent('.cx-fx-opt[data-i="0"] .cx-fx-ostat')) && (await page.$eval('[data-act="save"]', (b) => b.disabled)), "");
  await page.click('[data-addvar="Distance"]'); await page.waitForTimeout(150);
  await page.fill('.cx-fx-opt[data-i="1"] [data-f="oname"]', "Swamp"); await page.click('.cx-fx-opt[data-i="1"] [data-f="oexpr"]'); await page.keyboard.type("Distance ÷ 10, minimal 2"); await page.waitForTimeout(200);
  check("Save stays off while a choice has no valid formula", !(await page.$eval('[data-act="save"]', (b) => b.disabled)), "");
  await page.click('.cx-fx-dlg [data-oadd]'); await page.waitForTimeout(150); check("+ Add choice adds a row", (await page.$$(".cx-fx-opt")).length === 3, "");
  check("a choice without a formula blocks Save", await page.$eval('[data-act="save"]', (b) => b.disabled), "");
  await page.click('.cx-fx-opt[data-i="2"] [data-odel]'); await page.waitForTimeout(150); check("✕ removes it again", (await page.$$(".cx-fx-opt")).length === 2, "");
  await page.click('[data-act="save"]'); await page.waitForFunction(() => document.querySelector(".cx-fx select[data-sel]"), null, { timeout: 5000 }); await page.waitForTimeout(400);
  const sx = await page.$$eval(".cx-fx select[data-sel] option", (o) => o.map((x) => x.textContent)); check("the element has a dropdown with the names", sx.join() === "Road,Swamp", JSON.stringify(sx));
  check("…its label is shown", (await page.textContent(".cx-fx-sel small")) === "Terrain", "");
  const sel = '.cx-fx:has(select[data-sel])'; await page.fill(sel + ' input[data-v="Distance"]', "60"); check("the first choice calculates", (await page.textContent(sel + " .cx-fx-out")) === "2", await page.textContent(sel + " .cx-fx-out"));
  await page.selectOption(sel + " select[data-sel]", { label: "Swamp" }); await page.waitForTimeout(200); check("switching the choice uses the other formula", (await page.textContent(sel + " .cx-fx-out")) === "6", await page.textContent(sel + " .cx-fx-out"));
  await page.waitForTimeout(500); const sn = (await nodes()).find((x) => x.choice); check("the choice is saved in the element", sn && sn.choice === "o2" && sn.values.Distance === 60 && /Travel days \(Swamp\): 6/.test(sn.text), JSON.stringify(sn));
  await page.fill(sel + ' input[data-v="Distance"]', "5"); check("the minimal clause of the choice works", (await page.textContent(sel + " .cx-fx-out")) === "2", await page.textContent(sel + " .cx-fx-out")); await page.keyboard.press("Enter");
  // rename a choice in the editor: the element follows and keeps its choice; removing the chosen one falls back to the first
  await page.click(sel + " .cx-fx-name"); await page.waitForSelector(".cx-at-menu"); await page.click('.cx-at-menu :text("Edit formula")'); await page.waitForSelector(".cx-fx-dlg");
  check("the editor opens with the choices", (await page.$$(".cx-fx-opt")).length === 2 && (await page.inputValue('.cx-fx-opt[data-i="1"] [data-f="oname"]')) === "Swamp", "");
  await page.fill('.cx-fx-opt[data-i="1"] [data-f="oname"]', "Bog"); await page.waitForTimeout(100); await page.click('[data-act="save"]'); await page.waitForTimeout(500);
  check("renamed choice is shown and still selected", (await page.$eval(sel + " select[data-sel]", (s) => s.selectedOptions[0].textContent)) === "Bog", "");
  await page.click(sel + " .cx-fx-name"); await page.click('.cx-at-menu :text("Edit formula")'); await page.waitForSelector(".cx-fx-dlg"); await page.click('.cx-fx-opt[data-i="1"] [data-odel]'); await page.waitForTimeout(100); await page.click('[data-act="save"]'); await page.waitForTimeout(500);
  check("with the chosen one removed the first applies", (await page.$eval(sel + " select[data-sel]", (s) => s.selectedOptions[0].textContent)) === "Road" && (await page.textContent(sel + " .cx-fx-out")) === "0.17", await page.textContent(sel + " .cx-fx-out"));
  await page.click(sel + " .cx-fx-name"); await page.click('.cx-at-menu :text("Edit formula")'); await page.waitForSelector(".cx-fx-dlg"); await page.uncheck('.cx-fx-dlg [name="usesel"]'); await page.waitForTimeout(150);
  check("turning the dropdown off brings the first formula back", (await page.inputValue(".cx-fx-expr")) === "Distance ÷ 30", await page.inputValue(".cx-fx-expr")); await page.click('[data-act="save"]'); await page.waitForTimeout(500);
  check("the dropdown is gone from the element", (await page.$$("select[data-sel]")).length === 0, "");
  // ---- delete a formula: elements say so
  await page.click(".cx-fx >> nth=0 >> .cx-fx-name"); await page.click('.cx-at-menu :text("Edit formula")'); await page.waitForSelector(".cx-fx-dlg"); await page.click('[data-act="delete"]'); await page.click("[data-act=ok]"); await page.waitForTimeout(600);
  check("a deleted formula leaves a marked element behind", (await page.$$(".cx-fx.is-dead")).length >= 1, "");
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? "\n" + failed + " failed" : "all passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
