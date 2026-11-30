/** Ideas v0.9: groups (add with a group, filter, group-by view, rename, ungroup) and editing an existing idea from the capture box. */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping ideas2 test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-ideas2-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const page = await ctx.newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const j = (m, u, body) => page.evaluate(async ([m, u, body]) => (await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json(), [m, u, body]);
  const ideas = async () => await j("GET", "/api/ideas");
  // --- API: groups are normalised, case-insensitive
  const a = await j("POST", "/api/ideas", { text: "Ambush at the docks", group: "  encounter " }); const b2 = await j("POST", "/api/ideas", { text: "Rats in the cellar", group: "Encounter" }); const c = await j("POST", "/api/ideas", { text: "Buy a lantern" });
  check("API: a group is trimmed, and 'Encounter' joins the existing 'encounter'", a.group === "encounter" && b2.group === "encounter" && c.group === "", JSON.stringify([a.group, b2.group, c.group]));
  const u = await j("PATCH", "/api/ideas/" + c.id, { group: "shopping" }); check("API: PATCH sets the group", u.group === "shopping");
  // --- the Inbox shows groups
  await page.evaluate(() => window.cx.refreshIdeas()); await page.click("[data-nav=ideas]"); await page.waitForSelector(".cx-idea"); await page.waitForTimeout(400);
  check("ideas show their group as a tag", (await page.$$('.cx-idea .cx-grp[data-grp="encounter"]')).length === 2);
  { const got = (await page.$$eval("[data-gf]", (n) => n.map((x) => x.textContent.replace(/\d+$/, "")))).join("|"); check("there is a tag filter with every tag (and its count) plus 'No tags'", got === "All|#encounter|#shopping|No tags", got); }
  await page.click('[data-gf="encounter"]'); await page.waitForTimeout(250); check("choosing a group shows only its ideas", (await page.$$(".cx-idea")).length === 2);
  await page.click('[data-gf="__none__"]'); await page.waitForTimeout(250); check("'No group' shows the ungrouped ideas (none yet)", (await page.$$(".cx-idea")).length === 0);
  await page.click('[data-gf="all"]');
  // --- adding with a group from the Inbox box
  await page.click(".cx-idea-addbox .ProseMirror"); await page.waitForTimeout(300); await page.keyboard.type("Wolves on the road"); await page.fill(".cx-idea-grpin", "encounter"); await page.click(".cx-idea-addbox .ProseMirror"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(500);
  check("the add box stores the group typed next to it", (await ideas()).find((i) => i.text === "Wolves on the road").group === "encounter");
  // --- group-by view
  await page.click('[data-view="group"]'); await page.waitForTimeout(300);
  const heads = await page.$$eval(".cx-idea-grouphead", (n) => n.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  check("'Group by' makes one block per group with counts", heads.some((h) => h.startsWith("#encounter") && h.includes("3")) && heads.some((h) => h.startsWith("#shopping")), heads.join(" | "));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "ideas-groups.png") });
  // --- rename (and merge)
  await page.click('[data-gren="shopping"]'); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "errands"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  check("renaming a group changes its ideas", (await ideas()).find((i) => i.text === "Buy a lantern").group === "errands");
  await page.click('[data-gren="errands"]'); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "ENCOUNTER"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  check("renaming into an existing name merges the groups", (await ideas()).every((i) => i.group === "encounter"), JSON.stringify((await ideas()).map((i) => i.group)));
  await page.click('[data-gdel="encounter"]'); await page.waitForTimeout(500); check("'Ungroup' removes the group but keeps the ideas", (await ideas()).length === 4 && (await ideas()).every((i) => i.group === ""));
  // --- set a group from the idea menu
  await page.click('[data-view="place"]'); await page.waitForTimeout(200);
  await page.locator(".cx-idea", { hasText: "Buy a lantern" }).locator('[data-a="more"]').click(); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Add tags" }).click(); await page.waitForSelector(".cx-modal input");
  await page.fill(".cx-modal input", "shop"); await page.keyboard.press("Enter"); await page.waitForTimeout(500); check("⋯ → Add to a group sets it", (await ideas()).find((i) => i.text === "Buy a lantern").group === "shop");
  // --- capture box: group + edit an existing idea
  await page.keyboard.press("Escape"); await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap .ProseMirror"); await page.waitForTimeout(400); await page.click(".cx-cap .ProseMirror"); await page.waitForTimeout(150); // typing starts only once the box has the focus (slow machines)
  await page.keyboard.type("Bandits at the bridge"); await page.click('.cx-cap-gchips [data-g="shop"]'); await page.click(".cx-cap-group input"); await page.keyboard.press("Control+a"); await page.keyboard.type("encounter"); await page.click(".cx-cap .ProseMirror"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(1200);
  for (let k = 0; k < 20 && !(await ideas()).find((i) => i.text === "Bandits at the bridge"); k++) await page.waitForTimeout(300);
  { const all = await ideas(); check("the capture box saves the idea with its group", (all.find((i) => i.text === "Bandits at the bridge") || {}).group === "encounter", JSON.stringify(all.map((i) => [i.text, i.group])) + " | cap: " + (await page.$$eval(".cx-cap .ProseMirror", (e) => e.map((x) => x.textContent)).catch(() => "?"))); }
  await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap"); await page.waitForTimeout(400); await page.keyboard.press("Alt+e"); await page.waitForSelector(".cx-cap-pick");
  const listed = await page.$$eval(".cx-cap-pick-it", (n) => n.map((x) => x.textContent)); check("Alt+E lists the open ideas", listed.length === 5 && listed.some((t) => t.includes("Bandits")), listed.join(" | "));
  await page.fill(".cx-cap-pick input", "bandits"); await page.waitForTimeout(150); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
  check("choosing one loads it for editing (title, text, group)", (await page.textContent(".cx-cap-title")).includes("Editing") && (await page.textContent(".cx-cap .ProseMirror")).includes("Bandits at the bridge") && (await page.inputValue(".cx-cap-group input")) === "encounter");
  await page.click(".cx-cap .ProseMirror"); await page.keyboard.press("Control+End"); await page.keyboard.type(" – three of them"); await page.fill(".cx-cap-group input", "ambush"); await page.click(".cx-cap .ProseMirror"); await page.keyboard.press("Control+Enter"); await page.waitForTimeout(600);
  const all = await ideas(); const edited = all.find((i) => i.text.startsWith("Bandits"));
  check("saving updates that idea (no duplicate), text and group", all.length === 5 && edited.text.includes("three of them") && edited.group === "ambush", JSON.stringify(all.map((i) => i.text + "|" + i.group)));
  // the 'Edit existing…' button works too and can be abandoned
  await page.keyboard.press("Alt+i"); await page.waitForSelector(".cx-cap"); await page.waitForTimeout(300); await page.click("[data-edit]"); await page.waitForSelector(".cx-cap-pick"); await page.keyboard.press("Escape"); await page.waitForTimeout(200);
  check("Esc closes just the picker, the capture box stays", (await page.$$(".cx-cap-pick")).length === 0 && (await page.$$(".cx-cap")).length === 1);
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} ideas2 check(s) FAILED` : "\nall ideas2 checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
