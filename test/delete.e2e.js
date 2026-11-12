/** Deleting pages: sidebar menu, confirmation, sub pages, places, ideas, tabs, undo, Trash view (restore / delete forever). */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping delete test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-del-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1200, height: 850 } })).newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json(), [m, u, body]);
  const mk = (o) => page.evaluate(async (o) => { const pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] }, ...o }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, o);
  const parent = await mk({ title: "Parent page" }), child = await mk({ title: "Child page", parentId: parent }), other = await mk({ title: "Other page" });
  const planet = await mk({ title: "Planet X", type: "planet", placed: true }), city = await mk({ title: "City Y", type: "city", placeParent: planet, placed: true });
  await j("POST", "/api/ideas", { text: "idea on parent", pageId: parent });
  await page.evaluate(() => window.cx.reloadPages()); await page.evaluate(() => window.cx.refreshIdeas());
  await page.evaluate((id) => window.codexApp.openPage(id), parent); await page.waitForTimeout(500);
  await page.evaluate((id) => window.codexApp.openPage(id, { newTab: true }), other); await page.waitForTimeout(300);
  // right click -> Delete…
  await page.click(".cx-side-head"); // make sure sidebar is drawn
  const node = page.locator(`.cx-node[data-id="${parent}"]`); await node.click({ button: "right" });
  check("right-click opens the page menu with Delete…", /Delete…/.test(await page.textContent(".cx-at-menu")));
  await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Delete…" }).click(); await page.waitForSelector(".cx-modal .cx-confirm-body");
  const body = await page.textContent(".cx-confirm-body");
  check("confirmation names sub pages and ideas", /1 sub page/.test(body) && /1 idea/.test(body), body);
  await page.click(".cx-modal [data-act=cancel]"); await page.waitForTimeout(100);
  check("cancel keeps the page", (await j("GET", "/api/page/" + parent)).title === "Parent page");
  await node.hover(); await page.locator(`.cx-node[data-id="${parent}"] [data-more]`).click();
  await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Delete…" }).click(); await page.waitForSelector(".cx-modal .cx-confirm-body");
  await page.click(".cx-modal [data-act=ok]"); await page.waitForTimeout(700);
  check("page and its sub page leave the sidebar", (await page.$$(`.cx-node[data-id="${parent}"], .cx-node[data-id="${child}"]`)).length === 0);
  check("files moved to the trash, not deleted", fs.existsSync(path.join(dir, "trash", parent + ".json")) && fs.existsSync(path.join(dir, "trash", child + ".json")) && !fs.existsSync(path.join(dir, "pages", parent + ".json")));
  const tabs = await page.evaluate(() => window.codexApp.tabs.map((t) => t.hist[t.i]));
  check("a tab that showed the deleted page moves to Home", tabs[0] === "home", JSON.stringify(tabs));
  check("idea of the deleted page moved to the Inbox", (await j("GET", "/api/ideas")).every((i) => i.pageId === null));
  check("undo toast is offered", (await page.textContent(".cx-toast")).includes("Undo"));
  await page.click(".cx-toast-btn"); await page.waitForTimeout(600);
  check("Undo restores page and sub page", (await page.$$(`.cx-node[data-id="${parent}"]`)).length === 1 && fs.existsSync(path.join(dir, "pages", child + ".json")));
  check("restored file no longer carries trash fields", !("trashedAt" in (await j("GET", "/api/page/" + child))));
  // deleting a place: children become unsorted
  await page.evaluate((id) => window.codexApp.openPage("home"), planet);
  const r = await j("DELETE", "/api/page/" + planet);
  const cityPg = await j("GET", "/api/page/" + city);
  check("deleting a place makes the places inside unsorted", r.ok && cityPg.placeParent === null && cityPg.placed === false, JSON.stringify(cityPg.placeParent));
  // trash view
  await page.evaluate(() => window.cx.reloadPages()); await page.click("[data-nav=trash]"); await page.waitForSelector(".cx-trash-row");
  check("Trash view lists the deleted page", (await page.textContent(".cx-trash-list")).includes("Planet X"));
  await page.locator(".cx-trash-row", { hasText: "Planet X" }).locator("[data-a=restore]").click(); await page.waitForTimeout(600);
  check("Restore puts it back", fs.existsSync(path.join(dir, "pages", planet + ".json")) && (await page.$$(`.cx-trash-row`)).length === 0);
  await j("DELETE", "/api/page/" + other); await page.evaluate(() => window.cx.reloadPages()); await page.click("[data-nav=home]"); await page.click("[data-nav=trash]"); await page.waitForSelector(".cx-trash-row");
  await page.locator(".cx-trash-row", { hasText: "Other page" }).locator("[data-a=purge]").click(); await page.waitForSelector(".cx-modal .cx-confirm-body");
  await page.click(".cx-modal [data-act=ok]"); await page.waitForTimeout(500);
  check("Delete forever removes it for good (after confirmation)", !fs.existsSync(path.join(dir, "trash", other + ".json")));
  await page.screenshot({ path: "/tmp/delete-trash.png" });
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} FAILED` : "\nall delete tests passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
