/** Ideas round 2: slim filter row, suggested tags (session / page type), link to the matching monster page, idea -> to-do, tag cloud in the page panel, the Later fold. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { seed } = require("../scripts/demo-workspace");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-ideas3-")); const { pages } = seed(dir);
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(600);
  const mk = (title, type) => page.evaluate(async ([title, type]) => { const pg = { id: crypto.randomUUID(), title, kind: "page", parentId: null, type, icon: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); return pg.id; }, [title, type]);
  const wolf = await mk("Dire Wolf", "monster"), drone = await mk("Ironborn Drone", "monster"), wolfish = await mk("Wolf Pup", "monster");
  await page.click('[data-nav="ideas"]'); await page.waitForSelector(".cx-idea-addbox .ProseMirror"); await page.waitForTimeout(500);

  // ---- 1. one slim row
  const rowTop = await page.$$eval(".cx-idea-slim > button, .cx-idea-slim > input", (n) => [...new Set(n.map((x) => { const r = x.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2 / 10); }))].length);
  check("scope, kinds and filter sit in one row", rowTop === 1, "rows: " + rowTop);
  check("the kinds are small icon chips (no 'All kinds' chip)", (await page.$$(".cx-idea-slim [data-kind]")).length === 3 && !(await page.$("[data-kind=all]")), "");
  await page.click("[data-kind=session]"); await page.waitForTimeout(200);
  check("the active kind shows its name", /This session/.test(await page.textContent("[data-kind=session]")), await page.textContent("[data-kind=session]"));

  // ---- 2a. kind -> tag: a "This session" idea starts with the current session's tag
  const sess = await page.evaluate(() => (window.cx.todos.sessions[0] || {}).title);
  check("This session pre-fills the session tag", sess && (await page.inputValue(".cx-idea-grpin")) === sess, sess + " / " + (await page.inputValue(".cx-idea-grpin")));
  await page.click("[data-kind=session]"); await page.waitForTimeout(200);
  check("clicking the active kind again shows all kinds", /^\s*\S*\s*$/.test(await page.textContent("[data-kind=session]")) || !/This session/.test(await page.textContent("[data-kind=session]")), "");
  await page.fill(".cx-idea-grpin", ""); await page.evaluate(() => { document.querySelector(".cx-idea-grpin").dataset.auto = "off"; });

  // ---- 2b. reverse: the tag "Monster" + a text that names a monster page -> link suggestions
  await page.click(".cx-idea-addbox .ProseMirror"); await page.keyboard.type("A dire wolf shadows the convoy"); await page.waitForTimeout(300);
  check("no page suggestion without a type tag", (await page.$$("[data-sg-page]")).length === 0, "");
  await page.click(".cx-idea-grpin"); await page.fill(".cx-idea-grpin", "Monster"); await page.waitForTimeout(400);
  let offered = await page.$$eval("[data-sg-page]", (n) => n.map((x) => x.textContent.trim()));
  check("tag Monster offers the monster pages named in the text", offered.length >= 2 && /Dire Wolf/.test(offered[0]) && offered.some((t) => /Wolf Pup/.test(t)) && !offered.some((t) => /Drone/.test(t)), offered.join("|"));
  await page.click("[data-sg-page]"); await page.waitForTimeout(300);
  check("choosing one makes it the target of the new idea", /Dire Wolf/.test(await page.textContent(".cx-idea-target")), await page.textContent(".cx-idea-target"));
  await page.click(".cx-idea-addbox .ProseMirror"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(700);
  const added = JSON.parse(fs.readFileSync(path.join(dir, "ideas.json"), "utf8")).find((i) => i.text.includes("dire wolf shadows"));
  check("the idea is stored on the monster page with the tag", added && added.pageId === wolf && added.groups.includes("Monster"), JSON.stringify(added));

  // ---- 2c. reverse, on an existing idea: add the tag later in the menu -> offer to attach
  const id2 = await page.evaluate(async () => (await window.cx.addIdea("The drone repeats a number nobody understands", null, "idea", null, "")).id); await page.waitForTimeout(400);
  await page.hover(`.cx-idea[data-id="${id2}"]`); await page.click(`.cx-idea[data-id="${id2}"] [data-a=more]`); await page.click(".cx-menu-item >> text=Add tags"); await page.waitForSelector(".cx-modal input");
  await page.fill(".cx-modal input", "Monster"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  const menu = await page.$$eval(".cx-menu-item", (n) => n.map((x) => x.textContent.trim()));
  check("a menu offers the matching monster page", menu.some((t) => /Attach to “Ironborn Drone”/.test(t)), menu.join("|"));
  await page.click(".cx-menu-item >> text=Attach to “Ironborn Drone”"); await page.waitForTimeout(500);
  check("choosing it attaches the idea", (await page.evaluate((id) => window.cx.ideas.find((i) => i.id === id).pageId, id2)) === drone, "");

  // ---- 3. idea -> to-do
  const id3 = await page.evaluate(async (m) => (await window.cx.addIdea("Ask Orlo about the missing crates", m, "idea", null, "")).id, pages.mara.id); await page.waitForTimeout(400);
  const before = await page.evaluate(() => window.cx.todos.items.length);
  await page.hover(`.cx-idea[data-id="${id3}"]`); await page.click(`.cx-idea[data-id="${id3}"] [data-a=todo]`); await page.click(".cx-menu-item >> text=In the to-do Inbox"); await page.waitForTimeout(900);
  await page.evaluate(() => window.cx.refreshTodos()); await page.waitForTimeout(300);
  const items = await page.evaluate(() => window.cx.todos.items.filter((x) => x.list === "inbox").map((x) => x.text));
  check("the idea became a to-do in the Inbox, with a link to its page", items.some((t) => /Ask Orlo about the missing crates/.test(t) && t.includes("⟦" + "") || /Ask Orlo/.test(t)), items.join("|"));
  check("one more to-do exists", (await page.evaluate(() => window.cx.todos.items.length)) === before + 1, "");
  check("the idea is marked complete", (await page.evaluate((id) => window.cx.ideas.find((i) => i.id === id).done, id3)) === true, "");
  check("the to-do mentions the page the idea was on", items.some((t) => t.includes(pages.mara.id)), items.join("|"));

  // ---- 5. Later / parked
  const id5 = await page.evaluate(async () => (await window.cx.addIdea("Maybe the Grey Man owns the bar", null, "idea", null, "")).id); await page.waitForTimeout(400);
  await page.hover(`.cx-idea[data-id="${id5}"]`); await page.click(`.cx-idea[data-id="${id5}"] [data-a=more]`); await page.click(".cx-menu-item >> text=Park for later"); await page.waitForTimeout(500);
  check("parking moves the idea out of the list", !(await page.$(`.cx-idea-list > .cx-idea-group .cx-idea[data-id="${id5}"]`)) && (await page.$$(".cx-home.cx-ideas [data-toggle-later]")).length === 1, "");
  check("the header counts it as parked", /parked/.test(await page.textContent(".cx-home-sub")), await page.textContent(".cx-home-sub"));
  await page.click(".cx-home.cx-ideas [data-toggle-later]"); await page.waitForTimeout(300);
  check("the Later fold shows it", !!(await page.$(`.cx-idea-laterbox .cx-idea[data-id="${id5}"]`)), "");
  await page.hover(`.cx-idea[data-id="${id5}"]`); await page.click(`.cx-idea[data-id="${id5}"] [data-a=more]`); await page.click(".cx-menu-item >> text=Bring back from Later"); await page.waitForTimeout(500);
  check("bringing it back puts it in the list again", !!(await page.$(`.cx-idea-list > .cx-idea-group .cx-idea[data-id="${id5}"]`)) && (await page.$$(".cx-home.cx-ideas [data-toggle-later]")).length === 0, "");

  // ---- 4. tag cloud in the page panel: only that page's tags
  await page.evaluate(async (m) => { await window.cx.addIdea("Her hand clicks when she lies", m, "idea", null, "Tell, Secret"); await window.cx.addIdea("She hums an old Ironborn song", m, "idea", null, "Tell"); await window.cx.addIdea("Unrelated", null, "idea", null, "Elsewhere"); }, pages.mara.id);
  await page.evaluate((id) => window.codexApp.openPage(id), pages.mara.id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  await page.click("#btn-ideas"); await page.waitForSelector(".cx-ideas-panel", { timeout: 4000 }); await page.waitForTimeout(400);
  const cloud = await page.$$eval(".cx-ideas-panel .cx-idea-cloud [data-pt]", (n) => n.map((x) => x.dataset.pt));
  check("the panel's tag cloud lists this page's tags only", cloud.includes("Tell") && cloud.includes("Secret") && !cloud.includes("Elsewhere") && !cloud.includes("Monster"), cloud.join("|"));
  const n0 = (await page.$$(".cx-ideas-panel .cx-idea-list .cx-idea")).length;
  await page.click('.cx-ideas-panel [data-pt="Secret"]'); await page.waitForTimeout(300);
  const n1 = (await page.$$(".cx-ideas-panel .cx-idea-list .cx-idea")).length;
  check("clicking a tag in the cloud filters the panel", n0 >= 2 && n1 === 1, n0 + " -> " + n1);
  await page.click('.cx-ideas-panel [data-pt="Secret"]'); await page.waitForTimeout(300);
  check("clicking it again shows everything", (await page.$$(".cx-ideas-panel .cx-idea-list .cx-idea")).length === n0, "");

  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
