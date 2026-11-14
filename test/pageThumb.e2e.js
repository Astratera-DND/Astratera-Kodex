/** A page without an emoji shows its cover as the little picture next to its name (mention, card, sidebar); with an emoji the emoji wins; with neither the default icon. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-thumb-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "npc", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const COVER = { src: "assets/c.png", posY: 30 };
  const a = await mk({ title: "Mit Cover", cover: COVER }); const e = await mk({ title: "Mit Emoji", icon: "🛡", cover: COVER }); const n = await mk({ title: "Nichts" });
  const host = await mk({ title: "Host", type: "location", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "pageMention", attrs: { id: a, label: "Mit Cover" } }, { type: "pageMention", attrs: { id: e, label: "Mit Emoji" } }, { type: "pageMention", attrs: { id: n, label: "Nichts" } }] }] } });
  await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, host); await page.waitForSelector(".cx-mention"); await page.waitForTimeout(500);
  const ico = await page.$$eval(".cx-mention", (m) => m.map((x) => { const i = x.querySelector(".cx-mention-ico"); const t = i.querySelector(".cx-thumb"); return t ? "thumb:" + t.style.backgroundImage : i.querySelector(".cx-i") ? "kodex-icon" : i.textContent; }));
  check("no emoji: the cover is the thumbnail", /^thumb:.*assets\/c\.png/.test(ico[0]), ico[0]);
  check("an emoji wins over the cover", ico[1] === "🛡", ico[1]);
  check("neither: the default page icon (a Kodex icon)", ico[2] === "kodex-icon", ico[2]);
  const side = await page.$$eval(".cx-node", (n) => n.map((x) => x.querySelector(".cx-node-title").textContent + "=" + (x.querySelector(".cx-thumb") ? "thumb" : (x.querySelector(".cx-node-ico .cx-i") ? "icon" : x.querySelector(".cx-node-ico").textContent))));
  check("the sidebar follows the same rule", side.includes("Mit Cover=thumb") && side.includes("Mit Emoji=🛡") && side.includes("Nichts=icon"), side.join("|")); // the default page icon is a Kodex icon in the sidebar (UI chrome), the page's own emoji stays an emoji
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\npage thumbnails ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
