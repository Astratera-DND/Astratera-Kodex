/** Icons: UI emoji become icons (sidebar plain, elsewhere gradient), user content stays untouched, Kurator shortcode, tooltips / options lose emoji. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-ico-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 850 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home"); await page.waitForTimeout(600);
  const txt = (sel) => page.evaluate((s) => document.querySelector(s).textContent, sel);
  check("the sidebar has icons instead of emoji", (await page.$$("#sidebar .cx-side-item .cx-i svg")).length >= 6 && !/[\u{1F300}-\u{1FAFF}]/u.test(await txt("#sidebar")), await txt("#sidebar"));
  const sw = await page.$eval('#sidebar [data-nav="home"] .cx-i svg', (e) => getComputedStyle(e).stroke); check("sidebar icons use the text colour (not the gradient)", !/url/.test(sw), sw);
  const tw = await page.$eval("#btn-cal .cx-i svg", (e) => getComputedStyle(e).stroke); check("other icons use the cyan gradient", /url/.test(tw), tw);
  // user content: a page with an emoji icon, a paragraph with emoji text, a title with emoji
  const id = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Dice 🎲 title", type: "page", parentId: null, tags: [], props: [], relations: [], icon: "🎲", doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Roll 🎲 and 🗡 now :kurator:" }] }] } }; await window.cxApi.createPage(pg); await window.cx.reloadPages(); return pg.id; });
  await page.evaluate((id) => window.cx.openPage(id), id); await page.waitForSelector(".ProseMirror"); await page.waitForTimeout(500);
  check("text in the editor is never touched", (await txt(".ProseMirror")).includes("Roll 🎲 and 🗡 now :kurator:"), await txt(".ProseMirror"));
  check("a page's own emoji icon stays an emoji (header + sidebar tree)", (await txt(".cx-pageicon")).includes("🎲") && (await page.$$eval(".cx-node-ico", (n) => n.some((x) => x.textContent.includes("🎲")))), "");
  // menus, shortcodes, tooltips, options
  const r = await page.evaluate(() => { const d = document.createElement("div"); d.id = "t1"; d.innerHTML = `<button title="🎲 Roll">🎲 Roll</button><span>:kurator: Export</span><span>:10: not an icon</span><select><option>🎯 Goal</option></select><input placeholder="🔎 find">`; document.body.appendChild(d); return new Promise((res) => setTimeout(() => res({ btn: d.querySelector("button").innerHTML, title: d.querySelector("button").title, kur: d.children[1].innerHTML, keep: d.children[2].textContent, opt: d.querySelector("option").textContent, ph: d.querySelector("input").placeholder }), 100)); });
  check("an emoji in a button becomes the d20 icon", /<svg/.test(r.btn) && !r.btn.includes("🎲"), r.btn);
  check("tooltips and placeholders lose the emoji", r.title === "Roll" && r.ph === "find", r.title + "|" + r.ph);
  check("<option> text loses the emoji (cannot hold an icon)", r.opt === "Goal", r.opt);
  check(":kurator: is the Kurator app icon (image)", /<img/.test(r.kur), r.kur);
  const zwj = await page.evaluate(() => { const d = document.createElement("div"); d.innerHTML = `<span>👩‍🚀 astronaut</span><span>🚀 rocket</span>`; document.body.appendChild(d); return new Promise((res) => setTimeout(() => res({ seq: d.children[0].innerHTML, solo: d.children[1].innerHTML }), 100)); });
  check("an emoji that is part of a longer one (👩‍🚀) is left whole", zwj.seq.includes("👩‍🚀") && !/<svg|<img/.test(zwj.seq), zwj.seq);
  check("…while the same emoji alone still becomes an icon", /<svg|<img/.test(zwj.solo), zwj.solo);
  check("an unknown :shortcode: stays text", r.keep === ":10: not an icon", r.keep);
  const kind = await page.evaluate(() => { document.querySelector('[data-nav="todo"]').click(); return new Promise((res) => setTimeout(res, 600)); }).then(async () => { await page.click("[data-new]"); await page.waitForSelector(".cx-tdm-tpls"); await page.click("[data-ok]"); await page.waitForSelector(".cx-td-gh .cx-i"); return page.$eval(".cx-td-gh .cx-i svg", (e) => getComputedStyle(e).stroke); });
  check("a colour that is already set (work kind) is kept for the icon", !/url/.test(kind) && /rgb/.test(kind), kind);
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nicons ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
