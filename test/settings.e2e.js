/** Settings dialog: shortcut editor (change / conflict / reset) and section roles + templates editor. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping settings test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-settings-e2e-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(400);
  const saved = () => page.evaluate(async () => (await (await fetch("/api/workspace")).json()).settings);
  // open via the default shortcut
  await page.keyboard.press("Control+Comma"); await page.waitForSelector(".cx-settings");
  check("Ctrl+, opens the settings on the Shortcuts tab", await page.$$eval(".cx-set-row", (r) => r.length) >= 16);
  const row = (id) => `.cx-set-row[data-id="${id}"]`;
  // change "New tab" to Alt+Shift+T
  await page.click(row("newTab") + " [data-change]"); await page.keyboard.press("Alt+Shift+KeyT"); await page.waitForTimeout(500);
  check("Change records the new keys", (await page.textContent(row("newTab") + " [data-keys]")).includes("Alt + Shift + T"), await page.textContent(row("newTab") + " [data-keys]"));
  let s = await saved(); check("…and writes them to codex.json", s.shortcuts && s.shortcuts.newTab === "Alt+Shift+T", JSON.stringify(s.shortcuts));
  // conflict
  await page.click(row("closeTab") + " [data-change]"); await page.keyboard.press("Alt+Shift+KeyT"); await page.waitForTimeout(200);
  check("a key already used is refused and names the owner", (await page.textContent(row("closeTab") + " [data-msg]")).includes("New tab"), await page.textContent(row("closeTab") + " [data-msg]"));
  await page.keyboard.press("Control+KeyC"); await page.waitForTimeout(150);
  check("copy / paste / undo are reserved", (await page.textContent(row("closeTab") + " [data-msg]")).includes("text editor"));
  await page.keyboard.press("KeyX"); await page.waitForTimeout(150);
  check("a plain key without Ctrl/Alt is refused", (await page.textContent(row("closeTab") + " [data-msg]")).includes("Ctrl"));
  await page.keyboard.press("Escape"); await page.waitForTimeout(200);
  check("Esc cancels the recording and keeps the dialog", !!(await page.$(".cx-settings")) && (await page.textContent(row("closeTab") + " [data-keys]")).includes("W"));
  // the new shortcut really works, the old one is gone
  await page.click(".cx-settings [data-x]"); const tabs0 = await page.evaluate(() => document.querySelectorAll(".cx-tab").length);
  await page.keyboard.press("Control+KeyT"); await page.waitForTimeout(250); const tabsOld = await page.evaluate(() => document.querySelectorAll(".cx-tab").length);
  await page.keyboard.press("Alt+Shift+KeyT"); await page.waitForTimeout(250); const tabsNew = await page.evaluate(() => document.querySelectorAll(".cx-tab").length);
  check("the new keys work, the old ones no longer do", tabsOld === tabs0 && tabsNew === tabs0 + 1, [tabs0, tabsOld, tabsNew].join());
  // reset
  await page.click('[data-settings]'); await page.waitForSelector(".cx-settings"); await page.click(row("newTab") + " [data-reset]"); await page.waitForTimeout(500);
  s = await saved(); check("Reset removes the override from codex.json", !s.shortcuts, JSON.stringify(s.shortcuts));

  // ---- sections
  await page.click('.cx-settings [data-tab="sections"]'); await page.waitForSelector(".cx-set-role");
  await page.click('.cx-set-role[data-role="secrets"] [data-toggle]'); await page.fill('.cx-set-role[data-role="secrets"] [data-f=name]', "Hidden stuff"); await page.press('.cx-set-role[data-role="secrets"] [data-f=name]', "Tab"); await page.waitForTimeout(500);
  s = await saved(); const sec = (s.sectionRoles || []).find((r) => r.id === "secrets");
  check("editing a built-in role stores only the difference", sec && sec.name === "Hidden stuff" && !("icon" in sec) && !("aliases" in sec), JSON.stringify(sec));
  check("the role list shows the new name", (await page.textContent('.cx-set-role[data-role="secrets"] .cx-set-role-head')).includes("Hidden stuff"));
  await page.click('.cx-set-role[data-role="secrets"] [data-role-reset]'); await page.waitForTimeout(400);
  s = await saved(); check("Reset to default removes the override", !s.sectionRoles, JSON.stringify(s.sectionRoles));
  // new role
  await page.click("[data-add-role]"); await page.waitForSelector('.cx-set-role[data-role="new-role"] [data-f=name]');
  await page.fill('.cx-set-role[data-role="new-role"] [data-f=name]', "Clues"); await page.press('.cx-set-role[data-role="new-role"] [data-f=name]', "Tab"); await page.waitForTimeout(300);
  await page.fill('.cx-set-role[data-role="new-role"] [data-f=aliases]', "hinweise, =indizien"); await page.press('.cx-set-role[data-role="new-role"] [data-f=aliases]', "Tab"); await page.waitForTimeout(300);
  await page.check('.cx-set-role[data-role="new-role"] [data-f=gm]'); await page.waitForTimeout(400);
  s = await saved(); const nr = (s.sectionRoles || []).find((r) => r.id === "new-role");
  check("a new role is stored in full (name, aliases, GM-only)", nr && nr.name === "Clues" && nr.gm === true && nr.aliases.join("|") === "hinweise|=indizien", JSON.stringify(nr));
  const det = await page.evaluate(() => { const r = window.cx.roles().find((x) => x.id === "new-role"); return r && r.name; });
  check("the app uses the role right away", det === "Clues", det);
  // templates
  await page.selectOption("[data-type]", "npc"); await page.waitForTimeout(200);
  const n0 = await page.$$eval("[data-tpl] .cx-set-tpl", (r) => r.length);
  await page.selectOption("select[data-add]", "new-role"); await page.waitForTimeout(500);
  s = await saved(); check("adding a role to a template stores that list", s.sectionTemplates && s.sectionTemplates.npc && s.sectionTemplates.npc.length === n0 + 1 && s.sectionTemplates.npc.slice(-1)[0] === "new-role", JSON.stringify(s.sectionTemplates));
  await page.click('[data-tpl] .cx-set-tpl[data-i="' + n0 + '"] [data-up]'); await page.waitForTimeout(400);
  s = await saved(); check("↑ moves it up", s.sectionTemplates.npc[n0 - 1] === "new-role", JSON.stringify(s.sectionTemplates.npc));
  const tplNow = await page.evaluate(() => window.cx.template("npc")); check("new NPC pages use the template", tplNow.includes("new-role"));
  await page.click('[data-tpl-reset]'); await page.waitForTimeout(400); s = await saved();
  check("Reset removes the template override", !s.sectionTemplates, JSON.stringify(s.sectionTemplates));
  // delete the role (it was removed from the template) – confirm dialog
  await page.selectOption("select[data-add]", "new-role"); await page.waitForTimeout(300);
  await page.click('.cx-set-role[data-role="new-role"] [data-role-del]'); await page.waitForSelector(".cx-modal-wrap:not(.cx-settings-wrap) .cx-btn-danger"); await page.click(".cx-modal-wrap:not(.cx-settings-wrap) .cx-btn-danger"); await page.waitForTimeout(500);
  s = await saved(); check("deleting a role also removes it from the templates", !(s.sectionRoles || []).length && !s.sectionTemplates, JSON.stringify([s.sectionRoles, s.sectionTemplates]));
  check("no page errors", !errs.length, errs.join(" | "));
  await b.close(); await srv.close(); console.log(failed ? failed + " FAILED" : "all ok"); process.exit(failed ? 1 : 0);
})();
