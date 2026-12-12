/** Name clashes: names in the same place come first, "Mark all as fine" (Home) and "All fine" (hint at the top of a page). */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping name clash weight test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-clash-weight-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json(), [m, u, body]);
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const at = (id, title) => [{ name: "Location", id, title }];
  const PL = await mk({ title: "Kharos", type: "planet" }); const R1 = await mk({ title: "Ashen Reach", type: "region", placeParent: PL }); const R2 = await mk({ title: "Salt Coast", type: "region", placeParent: PL });
  const C1 = await mk({ title: "Rust Gate", type: "city", placeParent: R1 }); const C2 = await mk({ title: "Far Port", type: "city", placeParent: R2 });
  await mk({ title: "Kellan", type: "npc", relations: at(C1, "Rust Gate") }); await mk({ title: "Kellen", type: "npc", relations: at(C1, "Rust Gate") }); // same place, only close
  await mk({ title: "Mr. Virell", type: "npc", relations: at(C2, "Far Port") }); await mk({ title: "Virells Wake", type: "city", placeParent: R1 }); // identical core name, far apart
  await mk({ title: "Orlandu", type: "npc" });
  await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate(() => window.codexApp.openPage("home")); await page.waitForSelector(".cx-clash-group");
  const order = () => page.$$eval(".cx-clash-group", (g) => g.map((x) => x.textContent.replace(/\s+/g, " ")));
  let o = await order(); check("two groups", o.length === 2, o.length);
  check("the pair in the same place comes first although the other is an identical name", /Kellan/.test(o[0]) && /Virell/.test(o[1]), o.join(" | "));
  check("it says where: same place · Rust Gate", /same place: Rust Gate/.test(o[0]), o[0]);
  check("the far-apart pair has no place chip or a weaker one", !/same place/.test(o[1]), o[1]);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "name-clash-weight.png") });
  await page.click("[data-sort]"); await page.waitForTimeout(400); o = await order();
  check("“Same place first” off: the identical name comes first again", /Virell/.test(o[0]) && /Kellan/.test(o[1]), o.join(" | "));
  await page.click("[data-sort]"); await page.waitForTimeout(400); o = await order(); check("…and on again", /Kellan/.test(o[0]), o.join(" | "));
  // mark all as fine
  await page.click("[data-allfine]"); await page.waitForSelector(".cx-modal [data-act=ok]"); check("a confirmation says how many", /Mark 2 pairs as fine/.test(await page.textContent(".cx-modal")), await page.textContent(".cx-modal"));
  await page.click('.cx-modal [data-act="ok"]'); await page.waitForTimeout(700);
  check("all groups are gone", (await page.$$(".cx-clash-group")).length === 0 && /No names that are easy to mix up/.test(await page.textContent(".cx-home-clash")));
  check("both pairs are saved as fine", (await j("GET", "/api/workspace")).settings.nameClashIgnore.length === 2);
  check("the toast offers Undo", /Marked 2 pairs as fine/.test((await page.locator(".cx-toast").allTextContents()).join(" ")));
  await page.click(".cx-toast >> text=Undo"); await page.waitForTimeout(700);
  check("Undo brings the pairs back", (await page.$$(".cx-clash-group")).length === 2 && (await j("GET", "/api/workspace")).settings.nameClashIgnore.length === 0);
  // a group of three: one button for the whole group
  for (const t of ["Dagon", "Dagan", "Degan"]) await mk({ title: t, type: "npc" }); await page.evaluate(() => window.cx.reloadPages()); await page.waitForTimeout(700);
  await page.locator(".cx-clash-group", { hasText: "Degan" }).locator("[data-groupfine]").click(); await page.waitForTimeout(600);
  check("“All of these are fine” clears that group only", (await page.$$(".cx-clash-group")).length === 2 && !(await page.textContent(".cx-home-clash")).includes("Degan"));
  // the hint at the top of a page: All fine
  const NEW = await mk({ title: "", type: "npc" }); await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage(id), NEW); await page.waitForSelector(".cx-title"); await page.waitForTimeout(400);
  await page.evaluate(() => window.cx.ignoreNameClashes([], {})); const n0 = (await j("GET", "/api/workspace")).settings.nameClashIgnore.length;
  await page.keyboard.type("Kellin", { delay: 30 }); await page.waitForSelector(".cx-clash-hint:not([hidden])", { timeout: 3000 });
  const hint = await page.textContent(".cx-clash-hint"); check("the hint lists both Kellan and Kellen with the place", hint.includes("Kellan") && hint.includes("Kellen") && hint.includes("All fine"), hint);
  await page.click(".cx-clash-hint [data-allfine]"); await page.waitForTimeout(800);
  const hid = await page.$eval(".cx-clash-hint", (e) => e.hidden), n1 = (await j("GET", "/api/workspace")).settings.nameClashIgnore.length; check("All fine marks both and the hint goes away", hid && n1 === n0 + 2, JSON.stringify({ hid, n0, n1, now: await page.textContent(".cx-clash-hint") }));
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} name clash weight check(s) FAILED` : "\nall name clash weight checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
