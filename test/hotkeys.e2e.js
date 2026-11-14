/** Shortcut editor: every app shortcut is listed (incl. quick to-do, pinned note), fixed keys are shown for reference, desktop hotkeys are editable when the host offers them. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const hk = { idea: "CommandOrControl+Alt+I", todo: "CommandOrControl+Alt+Shift+T" }; const defaults = { ...hk }; const calls = [];
  const host = { recent: () => [], forget() {}, renamed() {}, hotkeys: () => ({ ...hk, defaults }), setHotkeys(p) { calls.push(p); const failed = []; if (p.todo === "CommandOrControl+Alt+X") failed.push("todo"); else Object.assign(hk, p); return { ...hk, defaults, failed }; } };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-hk-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t", workspaceHost: host }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(500);
  await page.keyboard.press("Control+Comma"); await page.waitForSelector(".cx-settings"); await page.waitForTimeout(400);
  const ids = await page.$$eval(".cx-set-row[data-id]", (r) => r.map((x) => x.dataset.id));
  const all = await page.evaluate(() => Object.keys(window.__sc || {}));
  for (const id of ["quickIdea", "quickTodo", "pinnedNote", "ideasPanel", "searchPage", "npcName", "resolveSelection", "addSection"]) check("“" + id + "” is in the editor", ids.includes(id), ids.join());
  check("the Alt+P pinned note row shows its key", /Alt\s*\+\s*P/i.test(await page.textContent('.cx-set-row[data-id="pinnedNote"] [data-keys]')), await page.textContent('.cx-set-row[data-id="pinnedNote"] [data-keys]'));
  check("a reference list of the fixed keys in the tools is shown", /Inside the tools/.test(await page.textContent(".cx-set-cats")) && /Alt\+1/.test(await page.textContent(".cx-set-fixed")) && /Alt\+↑/.test(await page.textContent(".cx-set-fixed")), "");
  await page.waitForSelector('[data-gk="todo"]');
  check("the two desktop hotkeys are listed with their keys", /Alt/.test(await page.textContent('[data-gk="idea"] [data-keys]')) && /Alt/.test(await page.textContent('[data-gk="todo"] [data-keys]')), await page.textContent('[data-gk="todo"] [data-keys]'));
  await page.click('[data-gk="idea"] [data-change]'); await page.keyboard.press("Control+Alt+KeyJ"); await page.waitForTimeout(400);
  check("changing one saves it as an Electron accelerator", calls.length === 1 && calls[0].idea === "CommandOrControl+Alt+J", JSON.stringify(calls));
  await page.click('[data-gk="todo"] [data-change]'); await page.keyboard.press("Control+Alt+KeyX"); await page.waitForTimeout(500);
  check("a key another program already owns is reported", /taken/.test(await page.textContent('[data-gk="todo"] [data-msg]')), await page.textContent('[data-gk="todo"] [data-msg]'));
  await page.click('[data-gk="idea"] [data-off]'); await page.waitForTimeout(400);
  check("Off switches a hotkey off", hk.idea === "" && /off/.test(await page.textContent('[data-gk="idea"] [data-keys]')), JSON.stringify(hk));
  await page.click('[data-gk="idea"] [data-reset]'); await page.waitForTimeout(400); check("Reset brings the default back", hk.idea === defaults.idea, hk.idea);
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nhotkeys ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
