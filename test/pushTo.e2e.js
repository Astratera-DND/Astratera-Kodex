/** "Push to Kodex" (Kurator -> a page of Kodex): outline with stable ids, insert after a block, closed and open page, Ctrl+Z, retry guard, errors. */
const path = require("path"); const os = require("os"); const fs = require("fs"); const assert = require("assert");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping push-to test"); process.exit(0); }
const { createServer } = require("../src/server"); const LIVE = require("../src/live");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + (typeof extra === "string" ? extra : JSON.stringify(extra)))); if (!ok) failed++; };
const P = (s) => ({ type: "paragraph", content: [{ type: "text", text: s }] }); const li = (s, ...sub) => ({ type: "listItem", content: [P(s), ...sub] }); const ul = (...i) => ({ type: "bulletList", content: i });
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "codex-pushto-")); const epDir = path.join(tmp, "endpoints");
  const srv = createServer({ workspaceDir: path.join(tmp, "ws"), rendererDir: path.join(__dirname, "..", "renderer"), token: "t", live: true, endpointsDir: epDir });
  const port = await srv.listen(0); const ws = srv.ws; const ep = LIVE.readEndpoint("kodex", epDir);
  ws.savePage({ id: "mkt", kind: "page", type: "location", title: "Gantry Market", tags: [], props: [], relations: [], doc: { type: "doc", content: [P("First line"), P("Second line"), ul(li("Solder smell", ul(li("frying oil"))), li("Loud")), { type: "toggle", attrs: { open: true, role: "dialog", level: 0 }, content: [P("Dialog"), P("“Hello”")] }, P("Last line")] } });
  const call = (method, route, body, auth = true) => fetch(`http://127.0.0.1:${ep.port}/astratera/v1${route}`, { method, headers: { ...(auth ? { Authorization: "Bearer " + ep.token } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
  const file = () => ws.getPage("mkt"); const texts = (d) => JSON.stringify(d).match(/"text":"[^"]*"/g).map((x) => x.slice(8, -1));

  // ---- the feature list, closed page
  const ping = await call("GET", "/ping", null, false); check("ping lists page-outline and page-insert", ping.json && ping.json.features && ping.json.features.includes("page-outline") && ping.json.features.includes("page-insert"), ping.json);
  check("the endpoint file lists them too", (ep.features || []).includes("page-insert"), ep.features);
  const o = await call("GET", "/page/mkt/outline"); check("outline: 200 with 8 blocks incl. nested bullet, dialog and what is inside", o.status === 200 && o.json.blocks.length === 8, o.json && o.json.blocks.map((b) => b.type + ":" + b.depth + ":" + b.text));
  check("…depths and types", JSON.stringify(o.json.blocks.map((b) => b.type + b.depth)) === JSON.stringify(["paragraph0", "paragraph0", "bullet0", "bullet1", "bullet0", "dialog0", "paragraph1", "paragraph0"]), o.json.blocks.map((b) => b.type + b.depth));
  check("…the dialog's content says section: dialog", o.json.blocks[6].section === "dialog", o.json.blocks[6]);
  const o2 = await call("GET", "/page/mkt/outline"); check("a second outline gives the same ids", JSON.stringify(o.json.blocks.map((b) => b.id)) === JSON.stringify(o2.json.blocks.map((b) => b.id)));
  check("the ids were stored in the page file", JSON.stringify(file().doc).includes(o.json.blocks[1].id));
  check("outline of an unknown page: 404 found:false", (await call("GET", "/page/nope/outline")).status === 404);
  check("401 without the token", (await call("GET", "/page/mkt/outline", null, false)).status === 401 && (await call("POST", "/page/mkt/insert", { after: "end", markdown: "x" }, false)).status === 401);
  const id = (t) => o.json.blocks.find((b) => b.text === t).id; const before = file().updatedAt;

  // ---- insert, page closed
  const ins = await call("POST", "/page/mkt/insert", { after: id("Second line"), markdown: "Met **Mira** (see [Gantry](kodex:mkt))\n\n- a\n  - b", source: "kurator", requestId: "r1" });
  check("insert: 200, 3 blocks, first/last ids", ins.status === 200 && ins.json.ok && ins.json.inserted === 3 && ins.json.firstBlockId && ins.json.lastBlockId && ins.json.firstBlockId !== ins.json.lastBlockId, ins.json);
  check("…right after the block (page file)", JSON.stringify(texts(file().doc).slice(0, 6)) === JSON.stringify(["First line", "Second line", "Met ", "Mira", " (see ", "a"].slice(0, 6)) || texts(file().doc).indexOf("Met ") === 2, texts(file().doc));
  check("…the mention became a real page mention", JSON.stringify(file().doc).includes('"type":"pageMention"'), 0);
  check("…updatedAt moved", file().updatedAt !== before);
  const again = await call("POST", "/page/mkt/insert", { after: id("Second line"), markdown: "Met **Mira** (see [Gantry](kodex:mkt))\n\n- a\n  - b", requestId: "r1" });
  check("same requestId again: same answer, nothing inserted twice", JSON.stringify(again.json) === JSON.stringify(ins.json) && (JSON.stringify(file().doc).match(/Met /g) || []).length === 1, again.json);
  const after = await call("GET", "/page/mkt/outline"); check("the outline now has the new blocks (11) and old ids are unchanged", after.json.blocks.length === 11 && after.json.blocks.filter((b) => o.json.blocks.some((x) => x.id === b.id)).length === 8, after.json.blocks.length);
  check("the id given back for the new block is in the outline", after.json.blocks.some((b) => b.id === ins.json.firstBlockId) && after.json.blocks.some((b) => b.id === ins.json.lastBlockId));
  const st = await call("POST", "/page/mkt/insert", { after: "start", markdown: "Top" }); const en = await call("POST", "/page/mkt/insert", { after: "end", markdown: "Bottom" });
  check("start / end", st.status === 200 && en.status === 200 && texts(file().doc)[0] === "Top" && texts(file().doc).slice(-1)[0] === "Bottom", texts(file().doc));
  const inDlg = await call("POST", "/page/mkt/insert", { after: id("“Hello”"), markdown: "Reply" }); const d = file().doc.content.find((n) => n.type === "toggle");
  check("after a block inside a dialog: inside that dialog", inDlg.status === 200 && d.content.length === 3 && d.content[2].content[0].text === "Reply", JSON.stringify(d).slice(0, 200));
  const lst = await call("POST", "/page/mkt/insert", { after: id("Solder smell"), markdown: "- one" }); const L = file().doc.content.find((n) => n.type === "bulletList" && JSON.stringify(n).includes("Solder smell"));
  check("after a bullet: joins its list", lst.status === 200 && L.content.length === 3 && L.content[1].content[0].content[0].text === "one", JSON.stringify(L).slice(0, 200));
  const gone = await call("POST", "/page/mkt/insert", { after: "b_deleted", markdown: "x" }); const snap = JSON.stringify(file().doc);
  check("a block that is gone: 409 with an error, nothing inserted", gone.status === 409 && gone.json.error && JSON.stringify(file().doc) === snap, gone);
  check("400: empty markdown, bad after, not JSON", (await call("POST", "/page/mkt/insert", { after: "end", markdown: "  " })).status === 400 && (await call("POST", "/page/mkt/insert", { after: 5, markdown: "x" })).status === 400 && (await fetch(`http://127.0.0.1:${ep.port}/astratera/v1/page/mkt/insert`, { method: "POST", headers: { Authorization: "Bearer " + ep.token, "Content-Type": "application/json" }, body: "{" })).status === 400);
  check("404: unknown page", (await call("POST", "/page/nope/insert", { after: "end", markdown: "x" })).status === 404);

  // ---- open page in the editor
  ws.savePage({ id: "op", kind: "page", type: "location", title: "Open page", tags: [], props: [], relations: [], doc: { type: "doc", content: [P("Alpha"), P("Beta"), ul(li("one"), li("two")), P("Omega")] } });
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  await page.evaluate(() => window.codexApp.openPage("op")); await page.waitForSelector(".ProseMirror p");
  const ed = () => page.$$eval(".cx-editor .ProseMirror > *", (n) => n.map((x) => x.textContent.trim()));
  const oo = await call("GET", "/page/op/outline"); await page.waitForTimeout(1600);
  check("the open editor got the ids (nothing lost, page still loads the same)", oo.status === 200 && JSON.stringify(await ed()) === JSON.stringify(["Alpha", "Beta", "onetwo", "Omega"]), await ed());
  const eid = (t) => oo.json.blocks.find((x) => x.text === t).id;
  await page.click(".cx-editor .ProseMirror p >> text=Omega"); await page.keyboard.press("End"); await page.keyboard.type(" unsaved"); // typed, not saved yet
  const r1 = await call("POST", "/page/op/insert", { after: eid("Beta"), markdown: "From Kurator\n\n- k1\n- k2", requestId: "o1" });
  await page.waitForFunction(() => /From Kurator/.test(document.querySelector(".cx-editor .ProseMirror").textContent), null, { timeout: 5000 }).catch(() => {});
  const e1 = await ed(); check("open page: the new blocks appear at once, in place", r1.status === 200 && e1[0] === "Alpha" && e1[1] === "Beta" && e1[2] === "From Kurator", e1);
  check("…what was typed and not yet saved is still there", e1.some((t) => /Omega unsaved/.test(t)), e1);
  await page.waitForTimeout(1800); const f = ws.getPage("op"); check("…and the saved file has both (insert and the typed text)", /From Kurator/.test(JSON.stringify(f.doc)) && /Omega unsaved/.test(JSON.stringify(f.doc)) && (JSON.stringify(f.doc).match(/From Kurator/g) || []).length === 1, JSON.stringify(f.doc).slice(0, 300));
  await page.click(".cx-editor .ProseMirror p >> text=Alpha"); await page.keyboard.press("Control+z"); await page.waitForTimeout(300); const e2 = await ed();
  check("one Ctrl+Z takes the insertion away again", !e2.some((t) => /From Kurator|k1/.test(t)) && e2.some((t) => /Omega unsaved/.test(t)), e2);
  await page.waitForTimeout(1800); check("…and the saved file follows", !/From Kurator/.test(JSON.stringify(ws.getPage("op").doc)), JSON.stringify(ws.getPage("op").doc).slice(0, 200));
  await page.keyboard.press("Control+Shift+z"); await page.waitForTimeout(300); check("redo brings it back", (await ed()).some((t) => /From Kurator/.test(t)));
  const r3 = await call("POST", "/page/op/insert", { after: eid("one"), markdown: "Between", requestId: "o2" }); await page.waitForTimeout(1600); const e3 = await ed();
  check("after a list item: a paragraph cuts the list in two, in the editor too", r3.status === 200 && e3.join("|").includes("one|Between|two"), e3);
  const r4 = await call("POST", "/page/op/insert", { after: "end", markdown: "Appended" }); await page.waitForTimeout(1600); check("end on an open page", (await ed()).slice(-1)[0] === "Appended", await ed());
  await page.waitForTimeout(1800); const fd = ws.getPage("op").doc; check("the file matches the editor at the end", JSON.stringify(fd).includes("Between") && JSON.stringify(fd).includes("Appended"));
  // a page opened after an insert does not get it twice
  await page.evaluate(() => window.codexApp.openPage("home")); await page.waitForTimeout(300); await call("POST", "/page/op/insert", { after: "start", markdown: "While closed" }); await page.waitForTimeout(1500);
  await page.evaluate(() => window.codexApp.openPage("op")); await page.waitForSelector(".ProseMirror p"); await page.waitForTimeout(1800);
  check("opened after an insert: it is there once", (await ed()).filter((t) => t === "While closed").length === 1, await ed());
  check("no page errors", errs.length === 0, errs);
  await b.close(); await srv.close(); console.log(failed ? `\n${failed} FAILED` : "\nall ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
