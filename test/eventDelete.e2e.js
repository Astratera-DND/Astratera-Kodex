/** Deleting an event: the copy you are on goes, the other copies stay (“Delete all copies” removes everything), Ctrl+Z brings it back. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-evdel-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1500, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const S = await page.evaluate(async () => {
    const tl = window.cx.tl.timelines.find((t) => t.kind === "campaign"); for (const e of window.cx.tl.events.filter((x) => x.timeline === tl.id)) await window.cxApi.eventDelete(e.id); await window.cx.refreshTimelines();
    const mkPage = async (title, content) => { const pg = { id: crypto.randomUUID(), kind: "page", title, type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; };
    const pageB = await mkPage("Linked page B", [{ type: "paragraph" }]);
    const mk = (title, at, x = {}) => window.cx.saveEvent({ timeline: tl.id, track: tl.tracks[0].id, title, at, pages: [], kinds: ["normal"], ...x });
    const shared = await mk("The Rift opens", 1, { pages: [pageB], text: "Everything changed." }); const solo = await mk("Quiet day", 2);
    const pageA = await mkPage("Page A", [{ type: "paragraph", content: [{ type: "text", text: "intro" }] }, { type: "timelineEvent", attrs: { eventId: shared.id } }]);
    await window.cx.reloadPages(); await window.cx.refreshTimelines(); return { tl: tl.id, shared: shared.id, solo: solo.id, pageA, pageB };
  });
  const state = () => page.evaluate((id) => ({ onTl: window.cx.tl.events.some((e) => e.id === id), off: (window.cx.tl.detached || []).some((e) => e.id === id) }), S.shared);
  const soloOn = () => page.evaluate((id) => window.cx.tl.events.some((e) => e.id === id), S.solo);
  await page.evaluate(() => window.codexApp.openPage("timeline")); await page.waitForSelector(".cx-tl-ev"); await page.waitForTimeout(400);
  const menu = async (id, label) => { await page.locator('.cx-tl-ev[data-id="' + id + '"]').click({ button: "right" }); await page.locator(".cx-menu-item", { hasText: label }).first().click(); await page.waitForTimeout(250); };

  // 1. an event nobody else shows: simple confirm, Ctrl+Z restores it
  await menu(S.solo, "Delete…"); check("a lonely event asks a plain question", /not shown anywhere else/.test(await page.textContent(".cx-confirm-body")), await page.textContent(".cx-confirm-body"));
  await page.click('.cx-modal [data-act="ok"]'); await page.waitForTimeout(400); check("…and is deleted", !(await soloOn()), "");
  await page.mouse.click(700, 20); await page.keyboard.press("Control+z"); await page.waitForTimeout(600); check("Ctrl+Z brings it back", await soloOn(), "");

  // 2. a shared event: Delete from the timeline keeps it on the pages
  await menu(S.shared, "Delete…"); const body = await page.textContent(".cx-confirm-body");
  check("it says where the event stays (both pages)", /Page A/.test(body) && /Linked page B/.test(body), body);
  check("…and offers “Delete all copies” next to “Remove from the timeline”", (await page.locator(".cx-choice-actions .cx-btn", { hasText: "Remove from the timeline" }).count()) === 1 && (await page.locator(".cx-choice-actions .cx-btn", { hasText: "Delete all copies" }).count()) === 1, "");
  await page.locator(".cx-choice-actions .cx-btn", { hasText: "Remove from the timeline" }).click(); await page.waitForTimeout(500);
  let st = await state(); check("it left the timeline but lives on (detached)", !st.onTl && st.off, JSON.stringify(st));
  check("its card is gone from the timeline", (await page.$$('.cx-tl-ev[data-id="' + S.shared + '"]')).length === 0, "");
  await page.mouse.click(700, 20); await page.keyboard.press("Control+z"); await page.waitForTimeout(600); st = await state(); check("Ctrl+Z puts it back on the timeline", st.onTl && !st.off, JSON.stringify(st));

  // 3. page A still shows it after the timeline copy is removed
  await page.waitForSelector('.cx-tl-ev[data-id="' + S.shared + '"]'); await menu(S.shared, "Delete…"); await page.locator(".cx-choice-actions .cx-btn", { hasText: "Remove from the timeline" }).click(); await page.waitForTimeout(500);
  await page.evaluate((id) => window.codexApp.openPage(id), S.pageA); await page.waitForSelector(".cx-tle"); await page.waitForTimeout(500);
  check("page A still shows the event with its text", /The Rift opens/.test(await page.$eval(".cx-tle .cx-tle-title", (e) => e.value)) && /Everything changed/.test(await page.textContent(".cx-tle-body")), await page.textContent(".cx-tle"));
  check("…marked as off the timeline", /Off the timeline/.test(await page.textContent(".cx-tle-when")), await page.textContent(".cx-tle-when"));
  await page.evaluate((id) => window.codexApp.openPage(id), S.pageB); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);

  // 4. page block menu: “Delete all copies…” removes it everywhere; Ctrl+Z brings it back (block shows it again)
  await page.evaluate((id) => window.codexApp.openPage(id), S.pageA); await page.waitForSelector(".cx-tle"); await page.waitForTimeout(400);
  await page.click('.cx-tle [data-a="more"]'); const items = await page.$$eval(".cx-menu-item", (l) => l.map((x) => x.textContent));
  check("the block menu offers “Put back on the timeline” for it", items.some((x) => /Put back on the timeline/.test(x)), JSON.stringify(items));
  check("…and “Delete all copies…”", items.some((x) => /Delete all copies/.test(x)), JSON.stringify(items));
  await page.locator(".cx-menu-item", { hasText: "Delete all copies" }).click(); await page.waitForTimeout(300); check("the warning names the pages", /Linked page B/.test(await page.textContent(".cx-confirm-body")), await page.textContent(".cx-confirm-body"));
  await page.click('.cx-modal [data-act="ok"]'); await page.waitForTimeout(500); st = await state(); check("deleted everywhere", !st.onTl && !st.off, JSON.stringify(st));
  check("the block says the event no longer exists", /no longer exists/.test(await page.textContent(".cx-tle-gone")), "");
  await page.keyboard.press("Control+z"); await page.waitForTimeout(700); st = await state(); check("Ctrl+Z restores it (as it was: only on pages)", st.off && !st.onTl, JSON.stringify(st));
  check("…and the block shows it again", /The Rift opens/.test(await page.$eval(".cx-tle .cx-tle-title", (e) => e.value)), "");

  // 5. put it back on the timeline from the block
  await page.click('.cx-tle [data-a="more"]'); await page.locator(".cx-menu-item", { hasText: "Put back on the timeline" }).click(); await page.waitForTimeout(500); st = await state(); check("“Put back on the timeline” works", st.onTl && !st.off, JSON.stringify(st));

  // 6. the dialog from a page block: Delete = remove this block only
  await page.click('.cx-tle [data-a="more"]'); await page.locator(".cx-menu-item", { hasText: "Edit time" }).click(); await page.waitForSelector(".cx-ev");
  check("the dialog's Delete says what it removes (this page)", /Remove from this page/.test(await page.textContent('.cx-ev [data-act="delete"]')), await page.textContent('.cx-ev [data-act="delete"]'));
  await page.waitForTimeout(400); check("…and has Delete all copies next to it", await page.isVisible('.cx-ev [data-act="deleteall"]'), "");
  await page.click('.cx-ev [data-act="delete"]'); await page.waitForTimeout(500);
  check("the block is gone from the page, the event stays on the timeline", (await page.$$(".cx-tle")).length === 0 && (await state()).onTl, "");
  // 7. in the dialog from the timeline: Delete + Delete all copies
  await page.evaluate(() => window.codexApp.openPage("timeline")); await page.waitForSelector(".cx-tl-ev"); await page.waitForTimeout(300);
  await page.locator('.cx-tl-ev[data-id="' + S.shared + '"]').click(); await page.waitForSelector(".cx-ev"); await page.waitForTimeout(400);
  check("the dialog from the timeline: Delete and Delete all copies (the second one shows because a page links it)", (await page.textContent('.cx-ev [data-act="delete"]')).trim() === "Delete" && await page.isVisible('.cx-ev [data-act="deleteall"]'), "");
  await page.click('.cx-ev [data-act="deleteall"]'); await page.waitForTimeout(250); await page.click('.cx-modal [data-act="ok"]'); await page.waitForTimeout(500); st = await state(); check("Delete all copies from the dialog removes it", !st.onTl && !st.off, JSON.stringify(st));
  check("no page errors", errs.length === 0, errs.join("; "));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all ok"); process.exit(failed ? 1 : 0);
})();
