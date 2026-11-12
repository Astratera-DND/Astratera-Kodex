/**
 * Browser test of the editor: starts the server on a temporary empty workspace and drives it with Playwright.
 * Needs Playwright (npm i -D playwright && npx playwright install chromium); skips itself if it is not installed.
 */
const path = require("path"); const os = require("os"); const fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping e2e test"); process.exit(0); }
const { createServer } = require("../src/server");

const kinds = (n) => n.type + (n.type === "toggle" ? (n.attrs.open ? "+" : "-") : "") + (n.content && n.type !== "paragraph" && n.type !== "heading" ? "(" + n.content.map(kinds).join(",") + ")" : "");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-e2e-"));
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), title: "E2E", kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [] }; window.cx.upsertMeta(await (await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) })).json()); window.codexApp.openPage(pg.id); });
  await page.waitForSelector(".cx-prose"); await page.click(".cx-prose"); const K = page.keyboard;
  const doc = () => page.evaluate(() => window.codexApp.view.editor.getJSON().content);
  const last = async () => (await doc()).slice(-1)[0];
  const sel = async (key) => { await K.press(key); await page.waitForTimeout(150); };

  await K.type("> Toggle"); await K.press("Enter"); await K.type("child");
  let d = await doc(); check("'> ' makes an open toggle", d[0].type === "toggle" && d[0].attrs.open === true && d[0].content.length === 2, JSON.stringify(d[0]));
  await K.press("Enter"); await K.press("Enter"); await K.press("Enter");
  await K.type("- A"); await K.press("Enter"); await K.type("B"); await K.press("Tab");
  d = await doc(); check("Tab nests a bullet", JSON.stringify(d.slice(-1)[0]).includes('"bulletList"') && kinds(d.slice(-1)[0]).split("bulletList").length === 3, kinds(d.slice(-1)[0]));
  await K.press("Shift+Tab"); await K.press("Enter"); await K.press("Enter");
  await K.type("1. x"); check("'1. ' numbered list", (await last()).type === "orderedList");
  await K.press("Enter"); await K.press("Enter"); await K.type('" q'); check("'\" ' quote", (await last()).type === "blockquote");
  await K.press("Enter"); await K.press("Enter"); await K.type("[] t"); check("'[] ' to-do", (await last()).type === "taskList");
  await K.press("Enter"); await K.press("Enter"); await K.type(". p"); check("'. ' bullet", (await last()).type === "bulletList");
  await K.press("Enter"); await K.press("Enter"); await K.type("# H"); check("'# ' heading", (await last()).type === "heading");
  await K.press("Enter"); await K.type("a ~s~ b"); check("~x~ strike", JSON.stringify(await last()).includes('"strike"'));
  await sel("Shift+Home"); await K.press("Control+e"); check("Ctrl+E code mark", JSON.stringify(await last()).includes('"code"'));
  await K.press("End"); await K.press("Enter"); await K.type("zz"); await sel("Shift+Home"); await K.press("Control+Shift+Digit7"); check("Ctrl+Shift+7 makes toggle", (await last()).type === "toggle");
  await K.press("Enter"); await K.press("Enter"); await K.type("col"); await sel("Shift+Home"); await K.press("Control+h"); await page.waitForSelector(".cx-colormenu");
  await page.click(".cx-colormenu button[data-kind=bg][data-c=yellow]"); check("Ctrl+H colour menu applies background", JSON.stringify(await last()).includes('"bg":"yellow"'));
  await K.press("End"); await K.type(" more"); await sel("Shift+Home"); await K.press("Control+Shift+h"); check("Ctrl+Shift+H re-applies last colour", JSON.stringify(await last()).includes('"bg":"yellow"'));
  await K.press("Control+Shift+l"); await page.waitForSelector(".cx-modal-wrap", { timeout: 3000 }); check("Ctrl+Shift+L asks for a link", true); await K.press("Escape"); await page.waitForTimeout(150);
  await K.press("End"); await K.press("Enter"); await K.press("Enter"); await K.type("p1"); await K.press("Enter"); await K.type("p2"); await K.press("Tab");
  check("Tab indents a plain paragraph", (await last()).attrs.indent === 1, JSON.stringify(await last())); await K.press("Tab"); check("indent is capped at previous+1", (await last()).attrs.indent === 1);
  await K.press("Shift+Tab"); check("Shift+Tab outdents it", !(await last()).attrs.indent);

  // ---- block drag, side drop (columns), image file dropped at the edge of a block
  await page.evaluate(() => window.codexApp.view.editor.commands.setContent({ type: "doc", content: ["Alpha", "Beta", "Gamma", "Delta"].map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] })) }));
  const flat = () => page.evaluate(() => { const w = (n) => n.type === "text" ? n.text : n.type === "paragraph" ? (n.content || []).map(w).join("") : n.type === "image" ? "IMG" : "[" + n.type + ":" + (n.content || []).map(w).join("|") + "]"; return window.codexApp.view.editor.getJSON().content.map(w).join(" "); });
  const par = (t) => page.locator(".cx-prose p", { hasText: t });
  const grip = async (t) => { const bb = await par(t).boundingBox(); await page.mouse.move(bb.x + 40, bb.y + 8); await page.waitForSelector(".cx-handle", { state: "visible" }); return page.locator(".cx-h-grip").boundingBox(); };
  let g = await grip("Delta"); let tb = await par("Alpha").boundingBox();
  await page.mouse.move(g.x + 8, g.y + 8); await page.mouse.down(); await page.mouse.move(tb.x + 100, tb.y + 3, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(200);
  check("dragging a block by its grip reorders", (await flat()) === "Delta Alpha Beta Gamma", await flat());
  g = await grip("Beta"); tb = await par("Gamma").boundingBox();
  await page.mouse.move(g.x + 8, g.y + 8); await page.mouse.down(); await page.mouse.move(tb.x + 200, tb.y + 5, { steps: 6 }); await page.mouse.move(tb.x + tb.width + 4, tb.y + 8, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(300);
  check("dropping on the right edge makes columns", (await flat()) === "Delta Alpha [columnList:[column:Gamma]|[column:Beta]]", await flat());
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const tb2 = await par("Alpha").boundingBox();
  await page.evaluate(async ([png, x, y]) => { const bin = Uint8Array.from(atob(png), (c) => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([bin], "dot.png", { type: "image/png" })); const el = document.elementFromPoint(x, y) || document.querySelector(".cx-prose"); for (const t of ["dragenter", "dragover", "drop"]) el.dispatchEvent(new DragEvent(t, { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true })); }, [png, tb2.x + 4, tb2.y + 8]);
  await page.waitForTimeout(800);
  check("image file dropped on a block's left edge makes columns", /^Delta \[columnList:\[column:IMG\]\|\[column:Alpha\]\]/.test(await flat()), await flat());
  g = await grip("Delta"); await page.locator(".cx-h-grip").click(); await page.waitForSelector(".cx-menu");
  await page.locator(".cx-menu-item", { hasText: "Delete" }).click(); await page.waitForTimeout(200);
  check("block menu deletes a block", !(await flat()).startsWith("Delta"), await flat());
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await sel("End");
  await K.press("Control+k"); await page.waitForSelector(".cx-search"); const on = () => page.$$eval(".cx-search-scopes .is-on", (n) => n.map((x) => x.textContent)[0]);
  check("Ctrl+K opens the type scope", /NPC/.test(await on()), await on()); await K.press("Control+k"); check("Ctrl+K again -> everything", (await on()) === "Everything", await on()); await K.press("Control+k"); check("Ctrl+K again -> this page", (await on()) === "This page", await on()); await K.press("Escape");
  await K.press("Control+f"); await page.waitForSelector(".cx-search"); check("Ctrl+F opens 'This page'", (await on()) === "This page", await on()); await K.press("Control+k"); check("Ctrl+K after Ctrl+F widens to type", /NPC/.test(await on()), await on()); await K.press("Escape");
  await page.waitForTimeout(1500);
  const saved = await page.evaluate(async () => { const id = window.codexApp.view.id; return (await (await fetch("/api/page/" + id)).json()).doc.content.length; });
  check("autosave wrote the page", saved === (await doc()).length, saved);
  check("no page errors", errs.length === 0, errs.join(";"));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `${failed} FAILED` : "all passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
