/** Window layouts in the UI: the boot tabs of a window, Save current layout, the searchable Load list (search by name and by tab title, Enter, Update, Rename, Delete), and the plain-browser message. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { Workspace } = require("../src/store"); const LAY = require("../src/layouts");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const P = (s) => ({ type: "paragraph", content: [{ type: "text", text: s }] });
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-lay-")); const w = new Workspace(dir).init("Layouts");
  const ids = { mira: "11111111-1111-4111-8111-111111111111", tavern: "22222222-2222-4222-8222-222222222222", harbour: "33333333-3333-4333-8333-333333333333" };
  for (const [k, title, type] of [["mira", "Mira the Smith", "npc"], ["tavern", "The Rusty Tavern", "location"], ["harbour", "Old Harbour", "location"]]) w.savePage({ id: ids[k], title, kind: "page", parentId: null, type, tags: [], props: [], relations: [], doc: { type: "doc", content: [P(title)] } });
  let page; const calls = []; let list = [];
  const host = { recent: () => [], forget() {}, renamed() {}, layouts: {
    list: () => list,
    async save(name) { calls.push(["save", name]); const st = await page.evaluate(() => window.codexApp.tabState()); const r = LAY.save(list, name, [{ bounds: { x: 5, y: 5, width: 1000, height: 700, maximized: false }, tabs: st.tabs, active: st.active }], 0); list = r.list; return { layout: r.layout, replaced: r.replaced }; },
    rename(id, name) { calls.push(["rename", id, name]); list = LAY.rename(list, id, name); }, remove(id) { calls.push(["remove", id]); list = LAY.remove(list, id); }, async load(id) { calls.push(["load", id]); },
  } };
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t", workspaceHost: host }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  const base = `http://127.0.0.1:${port}/?token=t`;
  page.setDefaultTimeout(6000);
  const toast = async () => (await page.textContent(".cx-toast")) || "";

  // --- a window of a loaded layout starts with exactly its tabs
  const boot = LAY.encodeBoot([{ hist: ["home", ids.mira], i: 1 }, { hist: [ids.tavern], i: 0 }, { hist: ["timeline"], i: 0 }], 1);
  await page.goto(base + "&win=7&boot=" + boot); await page.waitForSelector(".cx-tab"); await page.waitForTimeout(600);
  let st = await page.evaluate(() => window.codexApp.tabState());
  check("the window starts with the saved tabs and the saved active tab", st.tabs.length === 3 && st.active === 1 && st.tabs[0].hist.length === 2 && st.tabs[0].i === 1, JSON.stringify(st));
  check("the tab strip shows them by name", /Tavern/.test(await page.textContent(".cx-tab.is-active")) && /Mira/.test(await page.textContent("#tabs")), await page.textContent("#tabs"));
  check("the address no longer carries the boot text", !/boot=/.test(page.url()) && /win=7/.test(page.url()), page.url());
  await page.reload(); await page.waitForSelector(".cx-tab"); await page.waitForTimeout(500);
  st = await page.evaluate(() => window.codexApp.tabState()); check("a reload keeps those tabs", st.tabs.length === 3 && st.active === 1, JSON.stringify(st));
  await page.goto(base + "&win=8&boot=%%%garbage"); await page.waitForSelector(".cx-tab"); check("a damaged boot text just opens a normal window", (await page.evaluate(() => window.codexApp.tabState())).tabs.length >= 1 && !/boot=/.test(page.url()), page.url());
  await page.goto(base + "&win=7"); await page.waitForSelector(".cx-tab"); await page.waitForTimeout(500);
  check("the next start of that window finds the layout's tabs (they were stored)", (await page.evaluate(() => window.codexApp.tabState())).tabs.length === 3, "");

  // --- save
  page.evaluate(() => window.codexApp.saveLayout()); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Playing"); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
  check("Save current layout stores what the window reports", list.length === 1 && list[0].name === "Playing" && list[0].windows[0].tabs.length === 3 && list[0].windows[0].active === 1, JSON.stringify(list));
  check("it says what was saved", /Saved layout “Playing”.*1 window.*3 tabs/.test(await toast()), await toast());
  page.evaluate(() => window.codexApp.saveLayout()); await page.waitForSelector(".cx-modal input"); check("the name used last is offered again", (await page.inputValue(".cx-modal input")) === "Playing", await page.inputValue(".cx-modal input"));
  await page.fill(".cx-modal input", "playing"); await page.keyboard.press("Enter"); await page.waitForSelector("[data-act=ok]");
  check("an existing name (other capitals) asks before it replaces", /Replace/.test(await page.textContent(".cx-modal-title")) && calls.filter((c) => c[0] === "save").length === 1, JSON.stringify(calls));
  await page.click("[data-act=cancel]"); await page.waitForTimeout(300); check("Cancel leaves it alone", calls.filter((c) => c[0] === "save").length === 1, "");
  page.evaluate(() => window.codexApp.saveLayout()); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "playing"); await page.keyboard.press("Enter"); await page.waitForSelector("[data-act=ok]"); await page.click("[data-act=ok]"); await page.waitForFunction(() => /Updated/.test((document.querySelector(".cx-toast") || {}).textContent || ""), null, { timeout: 4000 }).catch(() => {});
  check("Replace saves again under the same layout", list.length === 1 && list[0].id && /Updated/.test(await toast()) && calls.filter((c) => c[0] === "save").length === 2, JSON.stringify(calls) + " toast=" + await toast() + " len=" + list.length);

  // a second layout, as if made on another day: one window, two locations
  list = LAY.save(list, "Writing", [{ bounds: { width: 1200, height: 800, maximized: true }, tabs: [{ hist: [ids.mira], i: 0 }, { hist: [ids.harbour], i: 0 }], active: 0 }], 0).list;

  // --- load list
  await page.keyboard.press("Escape"); await page.keyboard.press("Control+Alt+KeyL"); await page.waitForSelector(".cx-laypick"); await page.waitForTimeout(200);
  check("Ctrl+Alt+L opens the list with both layouts", (await page.$$(".cx-lay-row")).length === 2 && /Playing/.test(await page.textContent(".cx-laypick")) && /Writing/.test(await page.textContent(".cx-laypick")), await page.textContent(".cx-laypick"));
  check("each row says what is in it", /1 window · 2 tabs/.test(await page.textContent(".cx-lay-row:nth-child(2)")) && /Mira the Smith/.test(await page.textContent(".cx-lay-row:nth-child(2)")) && /Old Harbour/.test(await page.textContent(".cx-lay-row:nth-child(2)")), await page.textContent(".cx-lay-row:nth-child(2)"));
  await page.fill(".cx-laypick input", "harbour"); await page.waitForTimeout(150);
  check("searching finds a layout by a tab it contains", (await page.$$(".cx-lay-row")).length === 1 && /Writing/.test(await page.textContent(".cx-lay-row")), (await page.$$(".cx-lay-row")).length + "");
  await page.fill(".cx-laypick input", "play"); await page.waitForTimeout(150); check("…and by name", (await page.$$(".cx-lay-row")).length === 1 && /Playing/.test(await page.textContent(".cx-lay-row")), "");
  await page.fill(".cx-laypick input", "mira"); await page.waitForTimeout(150);
  check("several words / several hits: the name hit comes first (none here → saved order)", (await page.$$(".cx-lay-row")).length === 2, "");
  await page.fill(".cx-laypick input", "nothing like this"); await page.waitForTimeout(150); check("no match says so", /No layout matches/.test(await page.textContent(".cx-laypick")), await page.textContent(".cx-laypick"));
  await page.fill(".cx-laypick input", "writ"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  const writing = list.find((l) => l.name === "Writing");
  check("Enter loads the highlighted layout (the host does the rest) and the list closes", calls.some((c) => c[0] === "load" && c[1] === writing.id) && !(await page.$(".cx-laypick")), JSON.stringify(calls));

  // arrows + click
  await page.keyboard.press("Control+Alt+KeyL"); await page.waitForSelector(".cx-laypick"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  check("arrow keys move the choice", calls.filter((c) => c[0] === "load").slice(-1)[0][1] === writing.id, JSON.stringify(calls.slice(-1)));
  await page.keyboard.press("Control+Alt+KeyL"); await page.waitForSelector(".cx-laypick"); await page.click('.cx-lay-row:nth-child(1) .cx-picker-title'); await page.waitForTimeout(400);
  check("a click loads it too", calls.filter((c) => c[0] === "load").slice(-1)[0][1] === list[0].id, JSON.stringify(calls.slice(-1)));

  // --- rename / update / delete from the row
  await page.keyboard.press("Control+Alt+KeyL"); await page.waitForSelector(".cx-laypick"); await page.hover(".cx-lay-row:nth-child(2)");
  await page.click('.cx-lay-row:nth-child(2) [data-act="rename"]'); await page.waitForSelector(".cx-modal input >> nth=-1"); await page.fill(".cx-modal:not(.cx-laypick) input", "Writing night"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  check("Rename changes the name and the list shows it", list[1].name === "Writing night" && /Writing night/.test(await page.textContent(".cx-laypick")), JSON.stringify(list.map((l) => l.name)));
  await page.click('.cx-lay-row:nth-child(2) [data-act="update"]'); await page.waitForSelector("[data-act=ok]"); await page.click("[data-act=ok]"); await page.waitForTimeout(600);
  check("Update replaces it with the windows open now", list[1].windows[0].tabs.length === 3 && list[1].name === "Writing night", JSON.stringify(list[1]));
  await page.click('.cx-lay-row:nth-child(1) [data-act="delete"]'); await page.waitForSelector("[data-act=ok]"); check("Delete asks first", /Delete/.test(await page.textContent(".cx-modal-title >> nth=-1")), ""); await page.click("[data-act=ok]"); await page.waitForTimeout(500);
  check("Delete removes only the layout", list.length === 1 && (await page.$$(".cx-lay-row")).length === 1 && !!(await page.evaluate((id) => window.cx.pages.has(id), ids.mira)), JSON.stringify(list.map((l) => l.name)));
  await page.click('.cx-lay-row:nth-child(1) [data-act="delete"]'); await page.waitForSelector("[data-act=ok]"); await page.click("[data-act=ok]"); await page.waitForTimeout(400);
  check("an empty list explains how to make one", /No layouts yet/.test(await page.textContent(".cx-laypick")), await page.textContent(".cx-laypick"));
  await page.click("[data-save]"); await page.waitForSelector(".cx-modal input"); check("‘Save current layout…’ in the list opens the save dialog", !(await page.$(".cx-laypick")) && /Save current layout/.test(await page.textContent(".cx-modal-title")), "");
  await page.keyboard.press("Escape"); await page.waitForTimeout(200);
  check("no page errors", errs.length === 0, errs.join(" | "));

  // --- plain browser (no desktop host)
  const srv2 = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const p2 = await srv2.listen(0);
  const pg2 = await ctx.newPage(); await pg2.goto(`http://127.0.0.1:${p2}/?token=t`); await pg2.waitForSelector(".cx-home"); await pg2.waitForTimeout(400);
  await pg2.evaluate(() => window.codexApp.loadLayout()); await pg2.waitForTimeout(400);
  check("without the desktop app a toast explains, no list opens", /desktop app/.test((await pg2.textContent(".cx-toast")) || "") && !(await pg2.$(".cx-laypick")), (await pg2.textContent(".cx-toast")) || "");
  await b.close(); await srv.close(); await srv2.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nlayouts ui ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
