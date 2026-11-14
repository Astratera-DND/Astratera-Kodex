/** "Rasse: Stormborn" / "Alter: 35" typed inside an NPC page card (a card on a location page): Alt+R sets the NPC's race and age, the lines leave the text. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-profcard-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", ...(t ? { content: [{ type: "text", text: t }] } : {}) });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const WB = await mk({ title: "Stormborn", type: "folk" });
  const npc = await mk({ title: "Orlo", type: "npc", doc: { type: "doc", content: [P("Rasse: Stormborn"), P("Alter: 35 Jahre"), P("Ein Trommler.")] } });
  const loc = await mk({ title: "Lager", type: "location", doc: { type: "doc", content: [{ type: "pageCard", attrs: { id: npc, mode: "full" } }] } });
  await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, loc); await page.waitForSelector(".cx-pc-body .ProseMirror"); await page.waitForTimeout(800);
  await page.click(".cx-pc-body .ProseMirror"); await page.keyboard.press("Control+Home"); await page.keyboard.press("Alt+r"); await page.waitForTimeout(1500);
  const pg = await get(npc);
  check("the race relation was set on the card's NPC", (pg.relations || []).some((r) => r.name === "Race" && r.id === WB), JSON.stringify(pg.relations));
  check("the age was set", (pg.props || []).some((p) => /age|alter/i.test(p.name) && String(p.value) === "35"), JSON.stringify(pg.props));
  const text = JSON.stringify(pg.doc); check("the lines left the text", !/Rasse: Stormborn/.test(text) && !/Alter: 35/.test(text) && /Trommler/.test(text), text);
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nprofile in card ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
