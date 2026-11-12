/** Alt+R names → mentions: odd spaces in titles, a name shared by two pages (asked, not silently skipped), and the toast says what was not linked. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-resnames-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 800 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const open = async (id) => { await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500); };
  const line = () => page.evaluate(() => window.codexApp.view.editor.getJSON().content[0].content.map((n) => (n.type === "pageMention" ? "@" + n.attrs.id : n.text)));
  const alt = async () => { await page.click(".cx-prose"); await page.keyboard.press("Control+Home"); await page.keyboard.press("Alt+r"); };
  const TEXT = "Hier steht viel text und ein Iron Faith Hinweis.";
  // 1. a title with a non-breaking space
  const nb = await mk({ title: "Iron Faith", type: "faction" }); const t1 = await mk({ title: "Test one", type: "npc", doc: { type: "doc", content: [P(TEXT)] } }); await open(t1); await alt(); await page.waitForTimeout(700);
  check("a title with a non-breaking space is found", (await line()).includes("@" + nb), JSON.stringify(await line()));
  // 2. two pages with the same title: the DM is asked
  const two = await mk({ title: "Iron Faith", type: "page" }); const t2 = await mk({ title: "Test two", type: "npc", doc: { type: "doc", content: [P(TEXT)] } }); await open(t2); await alt();
  await page.waitForSelector(".cx-amb", { timeout: 5000 }); check("a name shared by two pages asks which one is meant", (await page.$$eval(".cx-amb-opt input", (e) => e.length)) === 3, "");
  await page.click(".cx-amb-set label:nth-of-type(2) input"); await page.click(".cx-amb [data-ok]"); await page.waitForTimeout(600);
  const l2 = await line(); check("the chosen page is linked", l2.includes("@" + two) || l2.includes("@" + nb), JSON.stringify(l2)); const chosen = l2.find((x) => x.startsWith("@"));
  check("the toast says so", /1 name linked/.test(await page.textContent(".cx-toast, .cx-toasts")), await page.textContent(".cx-toast, .cx-toasts"));
  await page.click(".cx-prose"); await page.keyboard.press("Control+z"); await page.waitForTimeout(400); check("one Ctrl+Z takes the link back", (await line()).join("") === TEXT, JSON.stringify(await line()));
  // 3. skip: nothing linked, and the toast names it
  await alt(); await page.waitForSelector(".cx-amb"); await page.click(".cx-amb [data-x]"); await page.waitForTimeout(600);
  const toasts = await page.evaluate(() => [...document.querySelectorAll(".cx-toast")].map((e) => e.textContent).join(" || "));
  check("skipping leaves the text and says which name was not linked", (await line()).join("") === TEXT && /not linked/.test(toasts) && /Iron/.test(toasts), toasts + JSON.stringify(await line()));
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nresolve names ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
