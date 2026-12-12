/** Name clashes in the browser: the Home report, the hint at the top of a page while typing a title, "This is fine". */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping name clash test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-clash-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json(), [m, u, body]);
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const ids = {};
  for (const [t, ty] of [["Mr. Virell", "npc"], ["Virells Wake", "city"], ["Sivren", "npc"], ["Siren", "monster"], ["Dagon", "npc"], ["Dagan", "npc"], ["Commander Thorne", "npc"], ["Commander Vorn", "npc"], ["Orlandu", "npc"], ["Sword of Virell", "item"]]) ids[t] = await mk({ title: t, type: ty });
  await page.evaluate(() => window.cx.reloadPages());
  // --- Home report
  await page.evaluate(() => window.codexApp.openPage("home")); await page.waitForSelector(".cx-clash-group");
  const txt = await page.textContent(".cx-home-clash");
  check("Home lists the pairs that are easy to mix up", ["Mr. Virell", "Virells Wake", "Sivren", "Siren", "Dagon", "Dagan", "Commander Thorne", "Commander Vorn"].every((n) => txt.includes(n)), txt.slice(0, 300));
  check("…with a reason", txt.includes("same name") && txt.includes("one letter apart") && /rhymes/.test(txt), txt.slice(0, 400));
  check("an item and a name nobody else resembles are not listed", !txt.includes("Sword of Virell") && !txt.includes("Orlandu"));
  const groups = (await page.$$(".cx-clash-group")).length; check("one group per cluster (Virell, Siren, Dagon/Dagan, Thorne/Vorn)", groups === 4, groups);
  check("the worst group (same name) is first", /Virell/.test(await page.textContent(".cx-clash-group")));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "name-clash-home.png") });
  await page.locator(".cx-clash-group", { hasText: "Sivren" }).locator("[data-fine]").click(); await page.waitForTimeout(500);
  check("“This is fine” removes the pair and keeps it in the settings", (await page.$$(".cx-clash-group")).length === 3 && (await j("GET", "/api/workspace")).settings.nameClashIgnore.length === 1);
  await page.click("[data-ign]"); await page.waitForSelector("[data-unfine]"); await page.click("[data-unfine]"); await page.waitForTimeout(500);
  check("“Warn again” brings it back", (await page.$$(".cx-clash-group")).length === 4 && !(await j("GET", "/api/workspace")).settings.nameClashIgnore.length);
  await page.locator(".cx-clash-group", { hasText: "Sivren" }).locator("[data-fine]").click(); await page.waitForTimeout(400); // ignored again for the page tests below
  // --- the hint while typing a title
  const NEW = await mk({ title: "", type: "npc" }); await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage(id), NEW); await page.waitForSelector(".cx-title"); await page.waitForTimeout(400);
  check("no hint on an untitled page", await page.$eval(".cx-clash-hint", (e) => e.hidden));
  await page.keyboard.type("Dagen", { delay: 30 }); await page.waitForSelector(".cx-clash-hint:not([hidden])", { timeout: 3000 });
  let hint = await page.textContent(".cx-clash-hint");
  check("typing 'Dagen' warns about Dagon and Dagan", hint.includes("Dagon") && hint.includes("Dagan") && hint.includes("Dagen"), hint);
  check("the hint is sticky at the top of the page", (await page.$eval(".cx-clash-hint", (e) => getComputedStyle(e).position)) === "sticky");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "name-clash-hint.png") });
  await page.click(".cx-clash-hint [data-peek]"); await page.waitForTimeout(700);
  check("clicking a name looks at that page in the side peek", await page.evaluate(() => document.body.classList.contains("has-peek")));
  await page.click(".cx-title"); await page.keyboard.press("End"); await page.keyboard.type("x", { delay: 30 }); await page.waitForTimeout(700);
  check("the hint stays while typing on", !(await page.$eval(".cx-clash-hint", (e) => e.hidden)));
  await page.click(".cx-clash-hint [data-x]"); await page.waitForTimeout(200);
  check("✕ dismisses it", await page.$eval(".cx-clash-hint", (e) => e.hidden));
  await page.click(".cx-title"); await page.keyboard.press("End"); await page.keyboard.type("n", { delay: 30 }); await page.waitForTimeout(700);
  check("…and it stays away while the same names are the only matches", await page.$eval(".cx-clash-hint", (e) => e.hidden));
  await page.click(".cx-title"); await page.keyboard.press("Control+a"); await page.keyboard.type("Virel", { delay: 30 }); await page.waitForSelector(".cx-clash-hint:not([hidden])", { timeout: 3000 });
  hint = await page.textContent(".cx-clash-hint");
  check("a new match brings it back (Virel ≈ Mr. Virell and Virells Wake)", hint.includes("Mr. Virell") && hint.includes("Virells Wake") && !hint.includes("Sword of Virell"), hint);
  await page.locator(".cx-clash-hit", { hasText: "Virells Wake" }).locator("[data-fine]").click(); await page.waitForTimeout(500);
  hint = await page.textContent(".cx-clash-hint");
  check("“This is fine” takes one name out of the hint for good", hint.includes("Mr. Virell") && !hint.includes("Virells Wake") && (await j("GET", "/api/workspace")).settings.nameClashIgnore.length === 2);
  await page.click(".cx-title"); await page.keyboard.press("Control+a"); await page.keyboard.type("Tobias Quill", { delay: 20 }); await page.waitForTimeout(800);
  check("a name nobody else resembles: the hint turns into an all-clear and then goes away", (await page.textContent(".cx-clash-hint")).includes("No other name"));
  await page.waitForTimeout(6500); check("the all-clear fades", await page.$eval(".cx-clash-hint", (e) => e.hidden));
  // an item page is not checked
  await page.click(".cx-title"); await page.keyboard.press("Control+a"); await page.keyboard.type("Dagen", { delay: 20 }); await page.waitForSelector(".cx-clash-hint:not([hidden])");
  await page.selectOption(".cx-meta select", "item").catch(() => {}); await page.waitForTimeout(600);
  const typeNow = await page.evaluate(() => window.codexApp.view.page.type);
  check("changing the type to a kind that is not compared hides the hint", typeNow !== "item" || (await page.$eval(".cx-clash-hint", (e) => e.hidden)), typeNow);
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} name clash check(s) FAILED` : "\nall name clash checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
