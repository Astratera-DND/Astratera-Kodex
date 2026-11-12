/** Workspace switcher in the sidebar: recent list, new, save as, open, rename (a fake host stands in for Electron). */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const W = require("../src/workspaces");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "codex-wse-")); const a = W.createWorkspace(root, "Astratera"), other = W.createWorkspace(root, "Side campaign");
  const calls = []; let recent = W.addRecent(W.addRecent([], other, "Side campaign", 1), a, "Astratera", 2); recent = W.addRecent(recent, path.join(root, "vanished"), "Vanished", 0);
  const host = { recent: () => recent, open: async (d) => calls.push(["open", d]), new: async (n) => calls.push(["new", n]), saveAs: async (n) => calls.push(["saveAs", n]), forget: (d) => { calls.push(["forget", d]); recent = W.forgetRecent(recent, d); }, renamed: (d, n) => calls.push(["renamed", n]) };
  const srv = createServer({ workspaceDir: a, rendererDir: path.join(__dirname, "..", "renderer"), token: "t", workspaceHost: host }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  check("the sidebar shows the workspace name", (await page.textContent(".cx-ws-name")).trim() === "Astratera");
  const open = async () => { await page.click("[data-ws]"); await page.waitForSelector(".cx-at-menu"); return page.$$eval(".cx-at-menu .cx-menu-title, .cx-at-menu .cx-menu-head", (n) => n.map((x) => x.textContent)); };
  let items = await open(); check("the menu lists recent workspaces, the current one checked", items.includes("✓ Astratera") && items.includes("Side campaign") && items.some((t) => t.startsWith("Vanished") && t.includes("missing")), items.join("|"));
  check("…and the actions", ["New workspace…", "Open another folder…", "Save workspace as…", "Rename workspace…"].every((t) => items.includes(t)), items.join("|"));
  await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Side campaign" }).click(); await page.waitForTimeout(700); check("clicking a recent workspace asks the host to open that folder", calls.some((c) => c[0] === "open" && c[1] === other), JSON.stringify(calls));
  await open(); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "New workspace" }).click(); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Frontier"); await page.keyboard.press("Enter"); await page.waitForTimeout(800);
  check("New workspace… hands the name to the host", calls.some((c) => c[0] === "new" && c[1] === "Frontier"), JSON.stringify(calls));
  await open(); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Save workspace as" }).click(); await page.waitForSelector(".cx-modal input");
  check("Save as… proposes a name", (await page.inputValue(".cx-modal input")) === "Astratera (copy)"); await page.fill(".cx-modal input", "Astratera Act II"); await page.keyboard.press("Enter"); await page.waitForTimeout(800);
  check("…and hands it to the host", calls.some((c) => c[0] === "saveAs" && c[1] === "Astratera Act II"), JSON.stringify(calls));
  await open(); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Rename workspace" }).click(); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Astratera – Season 2"); await page.keyboard.press("Enter"); await page.waitForTimeout(600);
  check("Rename updates the sidebar and the Home title", (await page.textContent(".cx-ws-name")).includes("Season 2") && (await page.textContent(".cx-home h1")).includes("Season 2"));
  check("…and codex.json", W.nameOf(a) === "Astratera – Season 2" && calls.some((c) => c[0] === "renamed"));
  await open(); await page.locator(".cx-at-menu .cx-menu-item", { hasText: "Vanished" }).click(); await page.waitForSelector(".cx-modal .cx-btn-primary, .cx-modal button"); await page.locator(".cx-modal button", { hasText: "Remove" }).click(); await page.waitForTimeout(500);
  check("a missing workspace can be removed from the list", calls.some((c) => c[0] === "forget") && !recent.some((r) => r.name === "Vanished"));
  check("no page errors", !errs.length, errs.join("|"));
  await b.close(); await srv.close();
  // without a host (browser / dev server): only rename
  const srv2 = createServer({ workspaceDir: other, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const p2 = await srv2.listen(0); const b2 = await chromium.launch(); const pg2 = await (await b2.newContext()).newPage();
  await pg2.goto(`http://127.0.0.1:${p2}/?token=t`); await pg2.waitForSelector(".cx-home"); await pg2.click("[data-ws]"); await pg2.waitForSelector(".cx-at-menu");
  const it2 = await pg2.$$eval(".cx-at-menu .cx-menu-title", (n) => n.map((x) => x.textContent)); check("without the desktop app only Rename is offered", it2.length === 1 && it2[0] === "Rename workspace…", it2.join("|"));
  await b2.close(); await srv2.close(); console.log(failed ? failed + " FAILED" : "all workspace checks passed"); process.exit(failed ? 1 : 0);
})();
