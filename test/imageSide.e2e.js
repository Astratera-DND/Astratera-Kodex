/** v0.43: an image takes a block next to it anywhere in the free space beside it (not only in a thin strip at its edge); text beside an image and image beside image. */
const path = require("path"), os = require("os"), fs = require("fs"), zlib = require("zlib");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server"); const { seed } = require("../scripts/demo-workspace");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
const crc = (buf) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const b of buf) x = t[(x ^ b) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
const png = (w, h, rgb) => { const raw = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), Buffer.from(Array(w).fill(rgb).flat())]))); const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); }; const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch("IHDR", ih), ch("IDAT", zlib.deflateSync(raw)), ch("IEND", Buffer.alloc(0))]); };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-imgside-")); seed(dir);
  const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const up = async (buf, name) => (await (await fetch(`http://127.0.0.1:${port}/api/asset?name=${name}`, { method: "POST", headers: { Cookie: "codex=t", "Content-Type": "image/png" }, body: buf })).json()).rel;
  const A = await up(png(300, 200, [200, 60, 60]), "a.png"), B = await up(png(300, 200, [60, 60, 200]), "b.png");
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const flat = () => page.evaluate(() => { const w = (n) => n.type === "text" ? n.text : n.type === "paragraph" ? (n.content || []).map(w).join("") : n.type === "image" ? "IMG" : "[" + n.type + ":" + (n.content || []).map(w).join("|") + "]"; return window.codexApp.view.editor.getJSON().content.map(w).join(" "); });
  const setup = async () => { const id = await page.evaluate(async ([A, B]) => { const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] }); const pg = { id: crypto.randomUUID(), kind: "page", title: "Img" + Math.random(), type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [P("Text eins"), { type: "image", attrs: { src: A, alt: "a" } }, P("Text zwei"), { type: "image", attrs: { src: B, alt: "b" } }, P("Ende")] } }; await window.cxApi.createPage(pg); return pg.id; }, [A, B]); await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, id); await page.waitForSelector(".cx-image-wrap"); await page.waitForTimeout(900); };
  const dragGrip = async (overEl, idx, toX, toY) => { const bb = await (await page.$$(overEl))[idx].boundingBox(); await page.mouse.move(bb.x + 60, bb.y + Math.min(30, bb.height / 2)); await page.waitForSelector(".cx-handle", { state: "visible" }); await page.waitForTimeout(250); const g = await page.locator(".cx-h-grip").boundingBox(); await page.mouse.move(g.x + 8, g.y + 8); await page.mouse.down(); await page.mouse.move(toX, toY, { steps: 10 }); await page.waitForTimeout(200); const cue = await page.evaluate(() => getComputedStyle(document.querySelector(".cx-sidecue")).display); await page.mouse.move(toX + 1, toY, { steps: 2 }); await page.mouse.up(); await page.waitForTimeout(400); return cue; };

  await setup(); const w2 = await (await page.$$(".cx-image-wrap"))[1].boundingBox();
  let cue = await dragGrip(".cx-image-wrap", 0, w2.x + w2.width + 250, w2.y + w2.height / 2);
  check("an image dragged into the free space right of another image: the cue shows", cue === "block", cue);
  check("… and the two images are side by side", (await flat()) === "Text eins Text zwei [columnList:[column:IMG]|[column:IMG]] Ende", await flat());

  await setup(); const w1 = await (await page.$$(".cx-image-wrap"))[0].boundingBox();
  await dragGrip(".cx-prose > p", 1, w1.x + w1.width + 120, w1.y + w1.height / 2);
  check("a text block dragged into the free space right of an image ends up beside it", /^Text eins \[columnList:\[column:IMG\]\|\[column:Text zwei\]\] IMG Ende$/.test(await flat()), await flat());
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); console.log(failed ? failed + " failed" : "image side ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
