/** Line breaks (Shift+Enter) in a nested NPC card reach the export exactly; the NPC page text comes back from Kurator through the review; "nothing to apply" is explained. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping line break test"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const SHOTS = process.env.CODEX_SHOTS || null;
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-brk-e2e-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const GATE = await mk({ title: "Gate", type: "city" }); await page.evaluate(() => window.cx.reloadPages());
  await page.evaluate((id) => window.codexApp.openPage(id), GATE); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  await page.evaluate(() => window.codexApp.view.editor.commands.focus("end")); await page.keyboard.type("/npc card"); await page.waitForTimeout(450); await page.keyboard.press("Enter"); await page.waitForSelector(".cx-modal input"); await page.fill(".cx-modal input", "Vaelen"); await page.keyboard.press("Enter"); await page.waitForTimeout(900);
  await page.evaluate(() => document.querySelector(".cx-pcard .cx-pc-body .ProseMirror").editor.commands.focus("end")); await page.waitForTimeout(200);
  await page.keyboard.type("Zeile eins"); await page.keyboard.press("Shift+Enter"); await page.keyboard.type("Zeile zwei"); await page.keyboard.press("Shift+Enter"); await page.keyboard.type("Zeile drei"); await page.waitForTimeout(1500);
  const V = await page.evaluate(() => [...window.cx.pages.values()].find((p) => p.title === "Vaelen").id);
  const pkg = await page.evaluate(async (id) => (await fetch("/api/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, format: "json" }) })).json(), GATE);
  const E = (n) => pkg.entities.find((x) => x.name === n);
  check("without a Summary section nothing goes into the summary (the text is in the page text only)", E("Vaelen").summary === "" && !E("Vaelen").targets.summary, JSON.stringify(E("Vaelen").summary));
  check("the card's line in the location text keeps them", E("Gate").body.markdown.includes("– Zeile eins  \nZeile zwei  \nZeile drei"), JSON.stringify(E("Gate").body.markdown));
  check("the page text keeps them", E("Vaelen").targets["note:body"].markdown === "Zeile eins  \nZeile zwei  \nZeile drei", JSON.stringify(E("Vaelen").targets["note:body"]));

  // Kurator sends the page text back with an extra first line
  const last = E("Vaelen").targets["note:body"]; const sha = (s) => require("crypto").createHash("sha1").update(s).digest("hex"); const md = "Dort erwartet euch ein  \nZeile eins  \nZeile zwei  \nZeile drei";
  const post = (pkgx) => page.evaluate(async (pkgx) => (await fetch("/api/kurator/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pkgx) })).json(), pkgx);
  const imp = await post({ format: "astratera-kurator-export", source: { campaign: { id: "c1", name: "Debug" } }, entities: [{ kuratorId: "npc_1", kodexId: V, kind: "npc", name: "Vaelen", targets: { "note:body": { markdown: md, hash: sha(md), base: last.hash } } }] });
  await page.waitForSelector(".cx-kur-pending", { timeout: 8000 }); await page.click(".cx-kur-pending"); await page.waitForSelector(".cx-kr .cx-kr-row", { timeout: 5000 }).catch(() => {}); const dlg = await page.$(".cx-kr");
  check("the review opens", !!dlg, "no dialog");
  if (dlg) {
    check("the page text is a normal row (Changed in Kurator, Take Kurator is the default)", (await page.textContent(".cx-kr-row")).includes("Changed in Kurator") && (await page.$eval('[data-act="take"]', (n) => n.classList.contains("is-on"))), await page.textContent(".cx-kr-row"));
    check("so Apply is available", !(await page.$eval("[data-apply]", (n) => n.disabled)) && (await page.textContent(".cx-kr-sum")).startsWith("1 change"), await page.textContent(".cx-kr-sum"));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "kurator-body.png") });
    await page.click("[data-apply]"); await page.waitForSelector(".cx-kr .cx-btn-primary[data-x]"); await page.click(".cx-kr .cx-btn-primary[data-x]"); await page.waitForTimeout(500);
    const pg = await get(V); const p0 = pg.doc.content.find((n) => n.type === "paragraph" && JSON.stringify(n).includes("Dort erwartet"));
    check("applied: new text, the line breaks are line breaks", p0 && p0.content.filter((n) => n.type === "hardBreak").length === 3, JSON.stringify(pg.doc).slice(0, 400));
  }
  // a package with only info-only parts
  const imp2 = await post({ format: "astratera-kurator-export", entities: [{ kuratorId: "npc_1", kodexId: V, kind: "npc", name: "Vaelen", targets: { "profile.race": { markdown: "Aetheborn" } } }] });
  await page.waitForSelector(".cx-kur-pending", { timeout: 8000 }); await page.click(".cx-kur-pending"); await page.waitForSelector(".cx-kr .cx-kr-row");
  check("nothing to apply: explained, Apply is off", (await page.textContent(".cx-kr-note")).includes("Nothing to apply") && (await page.$eval("[data-apply]", (n) => n.disabled)) && (await page.textContent(".cx-kr-sum")).includes("Nothing to apply"), await page.textContent(".cx-kr-sum"));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "kurator-nothing.png") });
  check("no script errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close();
  console.log(failed ? `\n${failed} line break check(s) FAILED` : "\nall line break checks passed"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
