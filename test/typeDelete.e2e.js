/** Type pages: delete pages (Select mode, Ctrl-click, right-click, Delete key) – gallery, list and table. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-tdel-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const ids = {}; for (const n of ["Aboleth", "Basilisk", "Cyclops", "Drake", "Ettin", "Furies"]) ids[n] = await mk({ title: n, type: "monster" });
  await page.evaluate(() => window.cx.reloadPages());
  const exists = (n) => page.evaluate((id) => window.cx.pages.has(id), ids[n]);
  await page.evaluate(() => window.codexApp.openPage("type:monster")); await page.waitForSelector(".cx-card[data-id]");
  const card = (n) => `.cx-card[data-id="${ids[n]}"]`;
  const confirmDelete = async () => { await page.waitForSelector(".cx-modal-wrap"); await page.click(".cx-modal-wrap button:has-text('Move to Trash')"); await page.waitForTimeout(900); };

  check("the toolbar has a Select button", await page.$("[data-selmode]") !== null, "");
  await page.click("[data-selmode]"); await page.click(card("Aboleth")); await page.click(card("Basilisk"));
  check("in Select mode clicking marks cards instead of opening them", (await page.$$eval(".cx-card.is-selected", (n) => n.length)) === 2 && await page.$(".cx-typehome") !== null, "");
  check("a Delete button shows the count", (await page.textContent("[data-seldel]")).trim() === "Delete 2", await page.textContent("[data-seldel]"));
  await page.click("[data-seldel]"); await confirmDelete();
  check("both pages are in the Trash", !(await exists("Aboleth")) && !(await exists("Basilisk")) && (await exists("Cyclops")), "");
  check("the type page redrew without them", (await page.$(card("Aboleth"))) === null && (await page.$(card("Cyclops"))) !== null, "");

  // right-click on one card
  await page.click(card("Cyclops"), { button: "right" }); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Delete…" }).click(); await confirmDelete();
  check("right-click → Delete removes that page", !(await exists("Cyclops")), "");

  // Ctrl-click + Delete key (list view)
  await page.click('[data-view="list"]'); await page.waitForSelector(".cx-db-li[data-id]");
  await page.click(`.cx-db-li[data-id="${ids.Drake}"]`, { modifiers: ["Control"] }); await page.click(`.cx-db-li[data-id="${ids.Ettin}"]`, { modifiers: ["Control"] });
  check("Ctrl-click selects in the list", (await page.$$eval(".cx-db-li.is-selected", (n) => n.length)) === 2, "");
  await page.keyboard.press("Delete"); await confirmDelete();
  check("the Delete key removes the selection", !(await exists("Drake")) && !(await exists("Ettin")) && (await exists("Furies")), "");

  // table view + Esc
  await page.click('[data-view="table"]'); await page.waitForSelector("tr[data-id]");
  await page.click(`tr[data-id="${ids.Furies}"]`, { modifiers: ["Control"] }); check("rows can be selected in the table", (await page.$$eval("tr.is-selected", (n) => n.length)) === 1, "");
  await page.keyboard.press("Escape"); check("Esc clears the selection", (await page.$$eval("tr.is-selected", (n) => n.length)) === 0, "");
  await page.click(`tr[data-id="${ids.Furies}"]`); await page.waitForSelector(".cx-prose");
  check("a plain click still opens the page", (await page.evaluate(() => window.codexApp.view && window.codexApp.view.id)) === ids.Furies, "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\ntype delete ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
