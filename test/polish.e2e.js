/** v0.39.1 polish: to-do rail shows the whole list name, section icon via the picker, empty atlas map explains itself, Notion import button, preset licence note. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { seed } = require("../scripts/demo-workspace"); const PRE = require("../src/statPresets");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-polish-")); seed(dir); let notion = 0;
  const host = { recent: () => [], forget() {}, renamed() {}, importNotion: async () => { notion++; } };
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t", workspaceHost: host }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1360, height: 820 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(700);
  const go = async (nav) => { await page.click(`[data-nav="${nav}"]`); await page.waitForTimeout(600); };

  // home: the Notion import tool sits below the Kurator import and asks the host
  const tools = await page.$$eval(".cx-home-tools .cx-tool b", (n) => n.map((x) => x.textContent.trim()));
  const ik = tools.findIndex((t) => /Import from Kurator/.test(t)), inn = tools.findIndex((t) => /Import from Notion/.test(t));
  check("“Import from Notion” is listed right below “Import from Kurator”", ik >= 0 && inn === ik + 1, tools.join(" | "));
  await page.click('[data-tool="notion"]'); await page.waitForTimeout(500);
  check("the button asks the desktop host to run the import", notion === 1, String(notion));
  check("the section detection text names the German titles as well", /Visuell/.test(await page.textContent(".cx-home-tools")), "");

  // to-do rail: a list with a due label still shows its whole name (the date sits under it)
  await go("todo"); await page.waitForSelector(".cx-td-rl[data-sel=l_prep]");
  const rail = await page.$eval('.cx-td-rl[data-sel="l_prep"] .cx-td-rname', (n) => ({ cut: n.scrollWidth > n.clientWidth + 1, t: n.textContent }));
  check("the rail shows “Session 15 prep” in full", !rail.cut, JSON.stringify(rail));
  check("the due date is its own line under the name", await page.$eval('.cx-td-rl[data-sel="l_prep"] .cx-td-rdue', (d) => d.getBoundingClientRect().top >= d.parentElement.querySelector(".cx-td-rname").getBoundingClientRect().bottom - 2), "");

  // settings: the section icon is chosen in the picker
  await page.keyboard.press("Control+Comma"); await page.waitForSelector(".cx-settings"); await page.click('[data-tab="sections"]'); await page.waitForSelector('.cx-set-role[data-role="secrets"]');
  await page.click('.cx-set-role[data-role="secrets"] [data-toggle]'); await page.waitForSelector('.cx-set-role[data-role="secrets"] [data-pick-icon]');
  check("the role icon is a button, not a text box", !(await page.$('.cx-set-role[data-role="secrets"] input[type=text][data-f=icon]')), "");
  await page.click('.cx-set-role[data-role="secrets"] [data-pick-icon]'); await page.waitForSelector(".cx-ipk"); await page.click('.cx-ipk [data-tab="kodex"]'); await page.fill(".cx-ipk-q", "skull"); await page.waitForTimeout(200); await page.click('.cx-ipk-e[data-v=":skull:"]'); await page.waitForTimeout(600);
  const saved = await page.evaluate(() => (window.cx.settings.sectionRoles || []).find((r) => r.id === "secrets"));
  check("the chosen Kodex icon is saved for the role", saved && saved.icon === ":skull:", JSON.stringify(saved));
  check("the role chip shows it as an icon", !!(await page.$('.cx-set-role[data-role="secrets"] .cx-set-role-head .cx-i')), "");
  await page.evaluate(() => document.querySelector(".cx-settings-wrap") && document.querySelector(".cx-settings-wrap").remove()); await page.waitForTimeout(200);

  // atlas: an empty map says what to do and can lay the places out
  await go("atlas"); await page.click('.cx-at-tree >> text="Cassiopeia Drift"'); await page.waitForTimeout(400); await page.click('text="Map"'); await page.waitForTimeout(700);
  check("an empty map shows a hint with a button", !!(await page.$(".cx-am-empty [data-empty-arrange]")), "");
  await page.click(".cx-am-empty [data-empty-arrange]"); await page.waitForTimeout(900);
  check("after placing, the hint is gone", !(await page.$(".cx-am-empty")), "");
  await page.click('text="Board"'); await page.waitForTimeout(500);
  check("atlas column names are not cut off", await page.$$eval(".cx-at-coltitle", (n) => n.every((x) => x.scrollWidth <= x.clientWidth + 1)), "");

  // stat block presets: the licence note
  check("every SRD preset is tagged and the attribution names the SRD 5.2", PRE.PRESETS.some((p) => p.source === "srd") && /SRD 5\.2/.test(PRE.ATTRIBUTION), "");

  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
