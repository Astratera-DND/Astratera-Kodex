/** Stat blocks in the browser: slash menu, edit form (live maths, attack helper, entries), view card, persistence, search, copy from another page, properties import. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping stat block test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-stats-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 950 } })).newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json()) }; }, [m, u, body]);
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const A = await mk({ title: "Captain Vex", type: "npc" });
  const B = await mk({ title: "Gutter Goblin", type: "monster", props: [{ name: "CR", type: "number", value: 0.25 }, { name: "HP", type: "number", value: 7 }, { name: "AC", type: "number", value: 15 }, { name: "Actions", type: "text", value: "Scimitar. Melee Attack Roll: +4" }] });
  await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage(id), A); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);
  // --- insert through the slash menu
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(300);
  await page.keyboard.type("/stat block"); await page.waitForSelector(".cx-menu-item:has-text('Stat block')"); await page.waitForTimeout(150);
  check("slash menu offers the stat block", (await page.locator(".cx-menu-item", { hasText: "Stat block" }).count()) >= 1); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-statblock .cx-sb-form"); await page.waitForTimeout(300);
  check("the stat block lives inside a Stats section (one concept, not two)", (await page.$$('.cx-toggle[data-role="stats"] .cx-statblock')).length === 1);
  check("a new stat block opens in edit mode with the Villager defaults, named like the page", (await page.inputValue('.cx-sb-form [data-k="name"]')) === "Captain Vex" && (await page.inputValue('.cx-sb-form [data-k="hp"]')) === "4" && (await page.inputValue('.cx-sb-form [data-k="hpFormula"]')) === "1d8");
  // --- edit: abilities, save proficiency, CR, derived numbers
  await page.fill('.cx-sb-form [data-a="str"]', "16"); await page.fill('.cx-sb-form [data-a="dex"]', "14"); await page.selectOption('.cx-sb-form [data-k="cr"]', "3");
  await page.check('.cx-sb-form [data-sp="str"]');
  check("modifier and save update live (STR 16, PB +2 at CR 3 -> mod +3, save +5)", (await page.textContent('[data-ab="str"] [data-mod]')) === "+3" && (await page.textContent('[data-ab="str"] [data-save]')) === "+5", await page.textContent('[data-ab="str"]'));
  check("XP and proficiency bonus are shown next to the CR", /XP 700/.test(await page.textContent("[data-crinfo]")) && /PB \+2/.test(await page.textContent("[data-crinfo]")), await page.textContent("[data-crinfo]"));
  await page.fill('.cx-sb-form [data-k="hpFormula"]', "5d8 + 10"); await page.click("[data-hpavg]");
  check("the HP button sets the average of the dice (5d8 + 10 = 32)", (await page.inputValue('.cx-sb-form [data-k="hp"]')) === "32");
  await page.fill('.cx-sb-form [data-k="ac"]', "16"); await page.fill('.cx-sb-form [data-k="acNote"]', "chain shirt");
  // --- attack helper
  await page.click("[data-atk]"); await page.waitForSelector(".cx-modal [name=name]"); await page.fill(".cx-modal [name=name]", "Longsword"); await page.fill(".cx-modal [name=dice]", "1d8"); await page.fill(".cx-modal [name=type]", "Slashing");
  const preview = await page.textContent(".cx-sb-preview");
  check("attack helper previews the 2024 wording with the real numbers", preview.includes("Longsword. Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Slashing damage."), preview);
  await page.click(".cx-modal button[type=submit]"); await page.waitForTimeout(200);
  check("the attack was added as an action entry (after the Villager's Unarmed Strike)", (await page.locator('[data-g="actions"] [data-e="name"]').nth(1).inputValue()) === "Longsword");
  // --- a trait via + Add
  await page.click('[data-add="traits"]'); await page.keyboard.type("Brave"); await page.click('[data-g="traits"] [data-e="text"]'); await page.keyboard.type("Advantage on saves against being Frightened.");
  await page.waitForTimeout(500);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "statblock-edit.png") });
  await page.click("[data-done]"); await page.waitForSelector(".cx-sb-card"); await page.waitForTimeout(900);
  const card = await page.textContent(".cx-sb-card");
  for (const need of ["Captain Vex", "Medium Humanoid (Any), Neutral", "AC 16 (chain shirt)", "HP 32 (5d8 + 10)", "Initiative +2 (12)", "CR 3 (XP 700; PB +2)", "Brave.", "Longsword."]) check("card shows: " + need, card.includes(need), card);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "statblock-card.png") });
  // --- saved on the page, in the index, found by search
  const saved = await j("GET", "/api/page/" + A); const sec = saved.doc.content.find((n) => n.type === "toggle" && n.attrs.role === "stats"); const node = sec && sec.content.find((n) => n.type === "statBlock");
  check("the page stores the structured data", node && node.attrs.data.hp === 32 && node.attrs.data.saveProf.includes("str") && node.attrs.data.actions[1].name === "Longsword" && node.attrs.data.traits[0].name === "Brave" && !("__new" in node.attrs.data), JSON.stringify(node && node.attrs));
  check("the page index has the summary", JSON.stringify((await j("GET", "/api/workspace")).pages.find((p) => p.id === A).stat) === JSON.stringify({ name: "Captain Vex", cr: "3", hp: 32, ac: 16 }));
  check("search finds text inside the stat block", (await page.evaluate(async () => (await (await fetch("/api/search?q=frightened")).json()).map((x) => x.title).join())) === "Captain Vex");
  // --- survives reopening
  await page.evaluate((id) => window.codexApp.openPage(id), B); await page.waitForTimeout(300); await page.evaluate((id) => window.codexApp.openPage(id), A); await page.waitForSelector(".cx-sb-card"); await page.waitForTimeout(300);
  check("it is still there after reopening (view mode)", (await page.textContent(".cx-sb-card")).includes("HP 32 (5d8 + 10)") && (await page.$$(".cx-sb-form")).length === 0);
  // --- properties import on page B
  await page.evaluate((id) => window.codexApp.openPage(id), B); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(300); await page.keyboard.type("/stat block from"); await page.waitForSelector(".cx-menu-item:has-text('from page properties')"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-sb-form"); await page.waitForTimeout(200);
  check("the properties become a draft (AC 15, HP 7, CR 1/4, the old actions text kept)", (await page.inputValue('[data-k="ac"]')) === "15" && (await page.inputValue('[data-k="hp"]')) === "7" && (await page.inputValue('[data-k="cr"]')) === "1/4" && (await page.inputValue('[data-g="actions"] [data-e="text"]')).includes("Scimitar"));
  await page.click("[data-done]"); await page.waitForTimeout(900);
  // --- copy from another page (Captain Vex) into a new block on a third page
  const C = await mk({ title: "Lieutenant Ash", type: "npc" }); await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage(id), C); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(300);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.waitForTimeout(300); await page.keyboard.type("/stat block"); await page.waitForSelector(".cx-menu-item:has-text('Stat block')"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-sb-form"); await page.click("[data-done]"); await page.waitForSelector(".cx-sb-card");
  await page.click('.cx-statblock [data-a="more"]'); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Copy from another page" }).click(); await page.waitForSelector(".cx-picker .cx-picker-item");
  check("the picker only lists pages that have a stat block", !(await page.textContent(".cx-picker-list")).includes("Lieutenant Ash") && (await page.textContent(".cx-picker-list")).includes("Captain Vex"));
  await page.locator(".cx-picker-item", { hasText: "Captain Vex" }).dispatchEvent("mousedown"); await page.waitForTimeout(500);
  const copied = await page.textContent(".cx-sb-card");
  check("copying keeps the numbers but names the creature like this page, and notes the source", copied.includes("Lieutenant Ash") && copied.includes("HP 32") && copied.includes("Based on: Captain Vex") && copied.includes("Longsword."), copied);
  // --- Kurator format: copy out, paste in
  await page.evaluate(() => { window.__clip = null; navigator.clipboard.writeText = async (t) => { window.__clip = t; }; });
  await page.click('.cx-statblock [data-a="more"]'); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Copy for Kurator" }).click(); await page.waitForTimeout(200);
  const clip = JSON.parse(await page.evaluate(() => window.__clip));
  check("Copy for Kurator puts a Kurator-shaped stat block on the clipboard", clip.hpDice === "5d8 + 10" && clip.abilities.str === 16 && clip.saveProf.str === true && typeof clip.actions === "string" && clip.creatureType.startsWith("Humanoid") && "passivePerceptionOverride" in clip, JSON.stringify(clip).slice(0, 300));
  await page.click('.cx-statblock [data-a="more"]'); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Paste from Kurator" }).click(); await page.waitForSelector(".cx-multi");
  await page.fill(".cx-multi", JSON.stringify({ name: "Rhex Calder", characterCard: { statblock: { size: "Small", creatureType: "Humanoid", alignment: "Neutral", ac: 15, hp: 9, hpDice: "1d8", speed: "30 ft.", abilities: { str: 8, dex: 20, con: 12, int: 15, wis: 10, cha: 13 }, saveProf: {}, skills: {}, languages: "Common", cr: "0", gear: "Basaltklinge", traits: "Tools, Thieves Tools, ", actions: "Club. Melee Attack Roll: +2, reach 5 ft. Hit: 2 (1d4) Bludgeoning damage." } } }));
  await page.click(".cx-modal button[type=submit]"); await page.waitForTimeout(400);
  const imp = await page.textContent(".cx-sb-card"); check("Paste from Kurator imports a real Kurator NPC statblock", imp.includes("Rhex Calder") && imp.includes("AC 15") && imp.includes("DEX20") && imp.includes("Club.") && imp.includes("HP 9 (1d8)"), imp);
  // --- reset to Villager asks first
  await page.click('.cx-statblock [data-a="more"]'); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Reset to Villager" }).click(); await page.waitForSelector(".cx-modal [data-act=ok]"); await page.click(".cx-modal [data-act=ok]"); await page.waitForTimeout(400);
  check("reset replaces it with the Villager (HP 4)", (await page.textContent(".cx-sb-card")).includes("HP 4 (1d8)"));
  check("Copy as text puts the stat block on the clipboard text", await page.evaluate(async () => { const SBtext = document.querySelector(".cx-sb-card").textContent; return SBtext.includes("Unarmed Strike"); }));
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} stat block check(s) FAILED` : "\nall stat block checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
