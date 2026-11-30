/** Synced blocks in the browser: create (slash / block menu), edit in place, shows on other pages, live update, unsync, remove, manager, safe delete. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping synced test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sync-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json()) }; }, [m, u, body]);
  const mk = (title, text) => page.evaluate(async ([title, text]) => { const pg = { id: crypto.randomUUID(), title, kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, [title, text]);
  const A = await mk("Page A", "alpha"), B = await mk("Page B", "beta");
  await page.evaluate(() => window.cx.reloadPages());
  const docOf = (id) => j("GET", "/api/page/" + id);
  // --- create via slash menu on page A
  await page.evaluate((id) => window.codexApp.openPage(id), A); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.commands.focus("end"); ed.commands.insertContent({ type: "paragraph" }); });
  await page.keyboard.type("/synced block (new"); await page.waitForTimeout(500); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-modal input"); await page.waitForTimeout(250); await page.keyboard.type("Harbour contact"); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-synced .cx-synced-body .ProseMirror"); await page.waitForTimeout(300);
  check("slash menu inserts a synced block with an embedded editor", (await page.$$(".cx-synced")).length === 1);
  await page.click(".cx-synced-body .ProseMirror"); await page.keyboard.type("Mara works at the harbour office"); await page.waitForTimeout(1200);
  const blocks = (await page.evaluate(async () => (await fetch("/api/synced")).json()));
  check("typing inside the block saves the shared content", blocks.length === 1 && blocks[0].text.includes("Mara works"), JSON.stringify(blocks));
  const id = blocks[0].id;
  await page.waitForTimeout(900);
  const pa = await docOf(A);
  check("page A stores only a reference, not the text", JSON.stringify(pa.doc).includes('"sharedBlock"') && !JSON.stringify(pa.doc).includes("Mara works"));
  // --- insert the same block on page B (picker)
  await page.evaluate((id) => window.codexApp.openPage(id), B); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.commands.focus("end"); ed.commands.insertContent({ type: "paragraph" }); });
  await page.keyboard.type("/synced block (exist"); await page.waitForTimeout(1000); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-picker .cx-picker-item"); await page.waitForTimeout(200);
  check("picker lists the existing block", (await page.textContent(".cx-picker-list")).includes("Mara works"));
  await page.locator(".cx-picker-item", { hasText: "Mara works" }).dispatchEvent("mousedown"); await page.waitForSelector(".cx-synced .ProseMirror"); await page.waitForTimeout(500);
  check("page B shows the same content", (await page.textContent(".cx-synced-body")).includes("Mara works at the harbour office"));
  await page.waitForTimeout(1000); await page.evaluate(() => window.cx.reloadPages()); await page.waitForTimeout(300);
  check("header says it is used in 2 places", /used in 2 places/.test(await page.textContent(".cx-synced-bar")), await page.textContent(".cx-synced-bar"));
  check("search finds the synced text on both pages", (await page.evaluate(async () => (await (await fetch("/api/search?q=harbour")).json()).map((x) => x.title).sort().join())) === "Page A,Page B");
  // --- edit on B, A updates (open A again) and live update through the poll
  await page.click(".cx-synced-body .ProseMirror"); await page.keyboard.press("Control+End"); await page.keyboard.type(" – knows the dock code"); await page.waitForTimeout(1200);
  await page.evaluate((id) => window.codexApp.openPage(id), A); await page.waitForSelector(".cx-synced .ProseMirror"); await page.waitForTimeout(500);
  check("edit made on page B shows on page A", (await page.textContent(".cx-synced-body")).includes("knows the dock code"), await page.textContent(".cx-synced-body"));
  await page.evaluate(async ([id]) => { await fetch("/api/synced/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Changed from another window" }] }] } }) }); await window.cx.refreshSynced(); }, [id]);
  await page.waitForTimeout(600);
  check("a change from elsewhere updates the open block live", (await page.textContent(".cx-synced-body")).includes("Changed from another window"));
  // --- remove from page A: block is kept
  await page.click('.cx-synced [data-a="more"]'); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Remove from this page" }).click(); await page.waitForTimeout(900);
  check("Remove from this page deletes only the reference", (await page.$$(".cx-synced")).length === 0 && (await j("GET", "/api/synced/" + id)).status === 200);
  check("an Undo is offered", (await page.textContent(".cx-toast")).includes("Undo"));
  // --- unsync on page B
  await page.evaluate((id) => window.codexApp.openPage(id), B); await page.waitForSelector(".cx-synced .ProseMirror"); await page.waitForTimeout(400);
  await page.click('.cx-synced [data-a="more"]'); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Unsync – make" }).click(); await page.waitForTimeout(1000);
  const pb = await docOf(B);
  check("Unsync turns it into a normal copy on this page", !JSON.stringify(pb.doc).includes("sharedBlock") && JSON.stringify(pb.doc).includes("Changed from another window"));
  // --- manager: block is now unused; delete protection
  await page.evaluate(() => window.cx.reloadPages()); await page.click("[data-nav=synced]"); await page.waitForSelector(".cx-sync-row"); await page.waitForTimeout(300);
  check("manager lists the block as unused", (await page.textContent(".cx-sync-row")).includes("unused"));
  // use it again on page A through the API, then delete must be refused
  const pgA = await docOf(A); pgA.doc.content.push({ type: "sharedBlock", attrs: { id } }); await page.evaluate(async (pg) => { await fetch("/api/page/" + pg.id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); }, pgA);
  const del = await j("DELETE", "/api/synced/" + id); check("API refuses to delete a block that is in use", del.status === 409, JSON.stringify(del));
  await page.evaluate(() => window.cx.reloadPages()); await page.click("[data-nav=home]"); await page.click("[data-nav=synced]"); await page.waitForSelector(".cx-sync-row"); await page.waitForTimeout(300);
  check("manager disables Delete while in use and shows the page", await page.$eval('.cx-sync-row [data-a="delete"]', (n) => n.disabled) && (await page.textContent(".cx-sync-row")).includes("Page A"));
  await page.screenshot({ path: "/tmp/synced-manager.png" });
  // make it unused again and delete from the manager
  pgA.doc.content.pop(); await page.evaluate(async (pg) => { await fetch("/api/page/" + pg.id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); }, pgA);
  await page.evaluate(() => window.cx.reloadPages()); await page.click("[data-nav=home]"); await page.click("[data-nav=synced]"); await page.waitForSelector(".cx-sync-row"); await page.waitForTimeout(300);
  await page.click('.cx-sync-row [data-a="delete"]'); await page.waitForSelector(".cx-modal .cx-confirm-body"); await page.click(".cx-modal [data-act=ok]"); await page.waitForTimeout(500);
  check("an unused block can be deleted from the manager", (await j("GET", "/api/synced/" + id)).status === 404);
  // --- block menu: Make synced block
  await page.evaluate((id) => window.codexApp.openPage(id), A); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.commands.setContent({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Convert me" }] }] }); });
  await page.hover(".cx-prose p"); await page.waitForSelector(".cx-h-grip"); await page.click(".cx-h-grip"); await page.locator(".cx-menu-item", { hasText: "Make synced block" }).click(); await page.waitForSelector(".cx-modal input"); check("Make synced block asks for a name, preset with the block text", (await page.inputValue(".cx-modal input")).includes("Convert me"), await page.inputValue(".cx-modal input")); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-synced .ProseMirror"); await page.waitForTimeout(400);
  check("block menu: Make synced block moves the content into the store", (await page.textContent(".cx-synced-body")).includes("Convert me") && (await page.evaluate(async () => (await (await fetch("/api/synced")).json()).some((x) => x.text.includes("Convert me")))));
  // ===== follow-ups: handles inside the block, backlinks, history, unsync everywhere =====
  const T = (t) => ({ type: "text", text: t }); const PP = (...c) => ({ type: "paragraph", content: c });
  const target = await mk("Target NPC", "target");
  const blk = (await j("POST", "/api/synced", { name: "Contact", doc: { type: "doc", content: [PP(T("Talk to "), { type: "pageMention", attrs: { id: target, label: "Target NPC" } }), PP(T("second line"))] } })).id;
  const mkp = (title, content) => page.evaluate(async ([title, content]) => { const pg = { id: crypto.randomUUID(), title, kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, [title, content]);
  const U1 = await mkp("User One", [PP(T("one")), { type: "sharedBlock", attrs: { id: blk } }]), U2 = await mkp("User Two", [{ type: "sharedBlock", attrs: { id: blk } }, PP(T("two"))]);
  await page.evaluate(() => window.cx.reloadPages());
  const bl = (await page.evaluate(async (id) => (await (await fetch("/api/backlinks/" + id)).json()).map((x) => x.title).sort().join(), target));
  check("mentions inside a synced block count as backlinks for every page showing it", bl === "User One,User Two", bl);
  // handle inside the block
  await page.evaluate((id) => window.codexApp.openPage(id), U1); await page.waitForSelector(".cx-synced .ProseMirror"); await page.waitForTimeout(600);
  await page.hover(".cx-synced-body .ProseMirror p:nth-child(2)"); await page.waitForTimeout(400);
  const vh = () => page.$$eval(".cx-handle", (n) => n.filter((h) => h.style.display !== "none").map((h) => { const g = h.querySelector(".cx-h-grip").getBoundingClientRect(); return { x: Math.round(g.left + g.width / 2), y: Math.round(g.top + g.height / 2) }; }));
  const handles = await vh();
  check("hovering a block inside a synced block shows exactly one drag handle", handles.length === 1, JSON.stringify(handles));
  const py = await page.$eval(".cx-synced-body p:nth-child(2)", (n) => n.getBoundingClientRect().top + 10), px = await page.$eval(".cx-synced-body p:nth-child(2)", (n) => n.getBoundingClientRect().left);
  await page.mouse.move(handles[0].x, handles[0].y, { steps: 8 }); await page.waitForTimeout(250); await page.mouse.click(handles[0].x, handles[0].y); await page.waitForTimeout(300);
  const menuText = await page.textContent(".cx-menu:not([style*='display: none'])");
  check("its menu is the inner block's menu (Turn into… is offered, which a synced block itself has not)", /Duplicate/.test(menuText) && /Heading 1|Text/.test(menuText) && !/Make synced block/.test(menuText), menuText.slice(0, 80));
  await page.locator(".cx-menu:not([style*='display: none']) .cx-menu-item", { hasText: "Duplicate" }).click(); await page.waitForTimeout(1200);
  check("duplicating a block inside the synced block changes the shared content", ((await j("GET", "/api/synced/" + blk)).doc.content || []).length === 3, JSON.stringify((await j("GET", "/api/synced/" + blk)).doc.content.map((x) => x.type)) + " dom p: " + (await page.$$(".cx-synced-body .ProseMirror > p")).length + " synced: " + (await page.$$(".cx-synced")).length + " texts: " + JSON.stringify(await page.$$eval(".cx-synced-body .ProseMirror > p", (n) => n.map((x) => x.textContent))));
  // version history
  await page.click('.cx-synced [data-a="more"]'); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Version history" }).click(); await page.waitForSelector(".cx-history .cx-hist-row");
  const rows = await page.$$eval(".cx-hist-row", (n) => n.length);
  check("history lists the current version and an earlier one", rows >= 2, rows);
  await page.locator(".cx-hist-row[data-t]").first().locator("[data-restore]").click(); await page.waitForTimeout(1000);
  check("Restore brings the earlier content back (2 blocks again)", ((await j("GET", "/api/synced/" + blk)).doc.content || []).length === 2 && (await page.$$(".cx-synced-body .ProseMirror > p")).length === 2);
  await page.screenshot({ path: "/tmp/synced-history.png" });
  // unsync everywhere from the page menu
  await page.click('.cx-synced [data-a="more"]'); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Unsync everywhere" }).click(); await page.waitForSelector(".cx-modal .cx-confirm-body");
  check("unsync everywhere names the affected pages", /User One/.test(await page.textContent(".cx-confirm-body")) && /User Two/.test(await page.textContent(".cx-confirm-body")));
  await page.click(".cx-modal [data-act=ok]"); await page.waitForTimeout(1200);
  const d1 = await docOf(U1), d2 = await docOf(U2);
  check("both pages now hold a normal copy", !JSON.stringify(d1.doc).includes("sharedBlock") && !JSON.stringify(d2.doc).includes("sharedBlock") && JSON.stringify(d1.doc).includes("second line") && JSON.stringify(d2.doc).includes("second line"));
  check("the open page was reloaded and shows plain content", (await page.$$(".cx-synced")).length === 0 && (await page.textContent(".cx-prose")).includes("second line"));
  check("the block is kept, now unused", (await j("GET", "/api/synced/" + blk)).refs.length === 0);
  await page.evaluate(() => window.cx.reloadPages()); await page.click("[data-nav=home]"); await page.click("[data-nav=synced]"); await page.waitForSelector(".cx-sync-row"); await page.waitForTimeout(300);
  check("manager shows History and Unsync everywhere buttons", (await page.$$('.cx-sync-row [data-a="history"]')).length >= 1 && (await page.$$('.cx-sync-row [data-a="unsyncall"]')).length >= 1);
  // --- missing block
  await page.evaluate((id) => window.codexApp.openPage(id), A); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.commands.setContent({ type: "doc", content: [{ type: "sharedBlock", attrs: { id: "00000000-0000-0000-0000-000000000000" } }] }); }); await page.waitForTimeout(600);
  check("a block that no longer exists is shown as missing, not as an error", (await page.textContent(".cx-synced")).includes("no longer exists"));
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} FAILED` : "\nall synced tests passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
