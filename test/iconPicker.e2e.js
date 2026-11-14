/** Icon picker: page icon (search, category, paste, Kodex icon, remove), recent list, to-do template / list / kind icons, shortcode rendering. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-ipk-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 850 } }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(700);
  const settle = () => page.waitForTimeout(350);
  const id = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Icon test", type: "page", parentId: null, tags: [], props: [], relations: [], icon: null, doc: { type: "doc", content: [{ type: "paragraph" }] } }; await window.cxApi.createPage(pg); await window.cx.reloadPages(); return pg.id; });
  await page.evaluate((id) => window.cx.openPage(id), id); await page.waitForSelector(".ProseMirror"); await settle();
  const iconOf = () => page.evaluate((id) => window.cx.pages.get(id).icon, id);
  // --- emoji by search
  await page.hover(".cx-icon-row"); await page.click("[data-act=icon]"); await page.waitForSelector(".cx-ipk");
  check("the picker opens on the emoji tab with categories", (await page.$$(".cx-ipk-cats button")).length >= 8 && (await page.$$(".cx-ipk-e")).length > 800, "");
  await page.keyboard.type("dragon"); await page.waitForTimeout(150);
  const first = await page.$eval(".cx-ipk-e", (e) => e.dataset.v);
  check("search finds emoji by English words (dragon)", /🐉|🐲/u.test(first), first);
  await page.keyboard.press("Enter"); await settle();
  check("Enter picks the first hit and sets the page icon", /🐉|🐲/u.test(await iconOf() || ""), await iconOf());
  check("the picker closes", !(await page.$(".cx-ipk")), "");
  check("the page icon is shown as the emoji (not swapped for an icon)", /🐉|🐲/u.test(await page.textContent(".cx-pageicon")), await page.textContent(".cx-pageicon"));
  // --- recent + categories + click
  await page.click(".cx-pageicon"); await page.waitForSelector(".cx-ipk");
  check("the picker shows the current icon and a Recent section", (await page.textContent(".cx-ipk-cur")).length > 0 && /Recent/.test(await page.textContent(".cx-ipk-grid")), "");
  await page.click('.cx-ipk-cats button[data-jump="4"]'); await page.waitForTimeout(200);
  const st = await page.$eval(".cx-ipk-grid", (g) => g.scrollTop); check("a category button scrolls to its section", st > 100, st);
  await page.click(".cx-ipk-grid .cx-ipk-e >> nth=1500"); await settle();
  check("clicking an emoji sets it", !!(await iconOf()) && (await iconOf()) !== "", await iconOf());
  // --- paste
  await page.click(".cx-pageicon"); await page.waitForSelector(".cx-ipk"); await page.fill(".cx-ipk-paste", "🛰️ satellite"); await page.click("[data-use]"); await settle();
  check("a pasted emoji is accepted (only the first emoji is used)", (await iconOf()) === "🛰️" || (await iconOf()) === "🛰", await iconOf());
  // --- Kodex icon
  await page.click(".cx-pageicon"); await page.waitForSelector(".cx-ipk"); await page.click('[data-tab="kodex"]'); await page.waitForTimeout(150);
  check("the Kodex tab lists icons", (await page.$$(".cx-ipk-k")).length >= 100, (await page.$$(".cx-ipk-k")).length);
  await page.fill(".cx-ipk-q", "sword"); await page.waitForTimeout(150); await page.click('.cx-ipk-k[data-v=":sword:"]'); await settle();
  check("a Kodex icon is stored as :name:", (await iconOf()) === ":sword:", await iconOf());
  check("…and shown as an icon in the page header and in the sidebar tree", (await page.$$(".cx-pageicon .cx-i svg")).length === 1 && (await page.$$(`.cx-node-ico .cx-i svg`)).length >= 1, "");
  await page.waitForTimeout(1800);
  check("a chosen icon survives a reload of the page list", await page.evaluate(async (id) => { await window.cx.reloadPages(); return window.cx.pages.get(id).icon === ":sword:"; }, id), "");
  const kur = await page.evaluate(async () => { const r = await fetch("/api/pages/list?token=t").catch(() => null); return r && r.ok ? r.json() : null; });
  // --- remove
  await page.click(".cx-pageicon"); await page.waitForSelector(".cx-ipk"); await page.click("[data-none]"); await settle();
  check("Remove clears the icon", (await iconOf()) === null && (await page.$eval(".cx-pageicon", (e) => e.hidden)), await iconOf());
  await page.click("[data-act=icon]").catch(async () => { await page.hover(".cx-icon-row"); await page.click("[data-act=icon]"); }); await page.waitForSelector(".cx-ipk"); await page.keyboard.press("Escape"); await settle();
  check("Esc cancels without a change", !(await page.$(".cx-ipk")) && (await iconOf()) === null, await iconOf());

  // --- to-do: template, kind and list icons
  await page.evaluate(() => document.querySelector('[data-nav="todo"]').click()); await page.waitForSelector(".cx-td-rl"); await settle();
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "lists", value: { id: "lx", name: "Icon list", icon: "✅", groups: [] } }])); await settle();
  await page.click('.cx-td-rl:has-text("Icon list")'); await page.waitForSelector('[data-act="lmenu"]'); await page.click('[data-act="lmenu"]'); await page.waitForSelector(".cx-menu >> text=Icon & colour"); await page.click(".cx-menu >> text=Icon & colour");
  await page.waitForSelector(".cx-menu >> text=Change icon"); await page.click(".cx-menu >> text=Change icon"); await page.waitForSelector(".cx-ipk");
  await page.keyboard.type("ship"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await settle();
  const li = await page.evaluate(() => window.cx.todos.lists.find((l) => l.id === "lx").icon); check("the list icon can be picked", !!li && li !== "✅" && !/^:/.test(li), li);
  await page.evaluate(() => window.cx.todoOps([{ op: "put", coll: "lists", value: { id: "lx", icon: ":map-2:" } }])); await settle();
  check("a :name: list icon is kept (not cut) and shown as an icon in the rail", (await page.evaluate(() => window.cx.todos.lists.find((l) => l.id === "lx").icon)) === ":map-2:" && !!(await page.$('.cx-td-rl:has-text("Icon list") .cx-i svg')), "");
  await page.click("[data-tpl]");
  const hasT = await page.waitForSelector(".cx-tdm-wide", { timeout: 3000 }).then(() => true).catch(() => false);
  if (hasT) {
    await page.click('.cx-tdm-tpl >> nth=0'); await page.waitForSelector(".cx-tdm-edit > .cx-tdm-row [data-ipk]"); await page.click(".cx-tdm-edit > .cx-tdm-row [data-ipk]"); await page.waitForSelector(".cx-ipk");
    await page.click('[data-tab="kodex"]'); await page.fill(".cx-ipk-q", "castle"); await page.waitForTimeout(150); await page.click(".cx-ipk-k >> nth=0"); await settle();
    const ti = await page.evaluate(() => window.cx.todos.templates[0].icon); check("a template icon can be a Kodex icon", /^:[a-z0-9-]+:$/.test(ti), ti);
    await page.click('[data-tab="kinds"]'); await page.waitForSelector(".cx-tdm-row[data-k] [data-ipk]"); await page.click(".cx-tdm-row[data-k] [data-ipk] >> nth=0"); await page.waitForSelector(".cx-ipk"); await page.fill(".cx-ipk-paste", "🔮"); await settle(); // a single pasted emoji is taken at once
    const ki = await page.evaluate(() => window.cx.todos.kinds[0].icon); check("a work kind icon can be picked", ki === "🔮", ki);
  } else check("the templates dialog opens", false, "no dialog");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\niconPicker ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
