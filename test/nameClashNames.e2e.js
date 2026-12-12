/** Name clashes on the NPC names page: ⚠ on free names, a hint while typing new ones, suggestions and 🎲 that avoid close names, the quick picker. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping name clash names test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-clash-names-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json(), [m, u, body]);
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const FOLK = await mk({ title: "Drakespawn", type: "folk" });
  for (const [t, ty] of [["Siren", "monster"], ["Dagon", "npc"], ["Virells Wake", "city"], ["Thorne", "npc"]]) await mk({ title: t, type: ty });
  const NPC = await mk({ title: "", type: "npc", relations: [{ id: FOLK, title: "Drakespawn" }] });
  await page.evaluate(() => window.cx.reloadPages());
  await page.click("[data-nav=names]"); await page.waitForSelector(".cx-names");
  await page.selectOption(".cx-nm-folk", FOLK);
  // typing new names: the hint appears before anything is added
  await page.fill(".cx-nm-add textarea", "Dagan, Degen\nOrlandu\nMarek, Mareck"); await page.waitForTimeout(700);
  const hint = await page.textContent(".cx-nm-clash"); const visible = await page.$eval(".cx-nm-clash", (e) => !e.hidden);
  check("typing names shows a hint before they are added", visible && hint.includes("Dagan") && hint.includes("Dagon"), hint);
  check("…also for names that sound like each other in the same box", hint.includes("Marek") && hint.includes("Mareck"), hint);
  check("…and nothing for a name nobody resembles", !hint.includes("Orlandu"), hint);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "name-clash-names-typing.png") });
  await page.fill(".cx-nm-add textarea", "Sivren, Orlandu, Kestrel, Bramwell, Tobias, Zephyra, Korrin, Ysmay"); await page.click(".cx-nm-add [data-add]"); await page.waitForTimeout(900);
  check("the hint goes away after adding", await page.$eval(".cx-nm-clash", (e) => e.hidden));
  await page.click('[data-f="all"]'); await page.waitForTimeout(1200);
  const flagged = await page.$$eval(".cx-nm", (els) => els.filter((e) => e.querySelector(".cx-nm-flag")).map((e) => e.querySelector(".cx-nm-name").textContent));
  check("⚠ marks the free name that is close to a page (Sivren ≈ Siren), and only that", flagged.join() === "Sivren", flagged.join());
  check("the tooltip says which page", ((await page.getAttribute(".cx-nm-flag", "title")) || "").includes("Siren"));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "name-clash-names-flag.png") });
  // suggestions never contain a close name
  await page.click('[data-tool="suggest"]'); await page.waitForSelector(".cx-nm-sugchip"); await page.waitForTimeout(300);
  let ok = true, bad = "";
  for (let round = 0; round < 4; round++) {
    const names = await page.$$eval(".cx-nm-sugchip", (n) => n.map((x) => x.getAttribute("data-sug")));
    const close = await page.evaluate((names) => names.filter((n) => window.cx.similarNames(n, { min: "close" }).length), names);
    if (close.length) { ok = false; bad += close.join(",") + " "; } await page.click("[data-sugmore]"); await page.waitForTimeout(250);
  }
  check("suggestions are never close to a page", ok, bad);
  // the quick picker
  await page.evaluate((id) => window.codexApp.openPage(id), NPC); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(400);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(300); await page.keyboard.press("Alt+n"); await page.waitForSelector(".cx-namepick");
  const sivren = await page.$$eval(".cx-namepick .cx-picker-item", (els) => els.filter((e) => e.textContent.includes("Sivren") && e.querySelector(".cx-nm-flag")).length);
  check("the picker shows ⚠ on the close name", sivren === 1);
  let picked = []; for (let i = 0; i < 14; i++) { await page.keyboard.press("Alt+d"); await page.waitForTimeout(40); picked.push(await page.$eval(".cx-namepick .cx-picker-item.is-on b", (e) => e.textContent)); }
  check("🎲 skips the close name (14 rolls)", !picked.includes("Sivren") && new Set(picked).size > 1, picked.join());
  await page.keyboard.type("Dagen"); await page.waitForTimeout(250);
  const addRow = await page.textContent(".cx-namepick .cx-picker-list");
  check("a new name typed into the picker shows the warning under it", addRow.includes("Add “Dagen”") && addRow.includes("Dagon"), addRow);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "name-clash-picker.png") });
  await page.keyboard.press("Escape");
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} name clash names check(s) FAILED` : "\nall name clash names checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
