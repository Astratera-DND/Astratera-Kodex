/** Block links: a stable id on the linked block, the copied link becomes a chip, the chip finds the block after it was moved (also to another page), duplicates do not share the id; the remove-formatting button. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-bl-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } }); await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://127.0.0.1:${port}` });
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t, marks) => ({ type: "paragraph", content: t ? [{ type: "text", text: t, ...(marks ? { marks } : {}) }] : [] });
  const mk = (title, content) => page.evaluate(async ([title, content]) => { const pg = { id: crypto.randomUUID(), kind: "page", title, type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content } }; await window.cxApi.createPage(pg); return pg.id; }, [title, content]);
  const A = await mk("Source page", [P("erste"), P("Das Ziel"), { type: "toggle", attrs: { open: true, level: 0 }, content: [P("Abschnitt"), P("innen")] }, P("letzte")]);
  const B = await mk("Notes", [P("hier kommt der Link hin"), P("fett", [{ type: "bold" }, { type: "color", attrs: { color: "red", bg: null } }])]);
  const C = await mk("Other page", [P("nichts")]);
  const open = async (id) => { await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, id); await page.waitForFunction((id) => window.codexApp.view && window.codexApp.view.id === id && window.codexApp.view.editor, id); await page.waitForTimeout(400); };
  const ed = (fn, arg) => page.evaluate(`(${fn})(window.codexApp.view.editor, ${JSON.stringify(arg === undefined ? null : arg)})`);

  // remove formatting
  await open(B);
  await ed(`(e) => { let f = 0, t = 0; e.state.doc.descendants((n, pos) => { if (n.isText && n.text === "fett") { f = pos; t = pos + n.nodeSize; } }); e.commands.focus(); e.commands.setTextSelection({ from: f, to: t }); }`); await page.waitForTimeout(300); await ed(`(e) => e.commands.setTextSelection({ from: e.state.selection.from, to: e.state.selection.to })`); await page.waitForTimeout(300);
  await page.waitForSelector('.cx-toolbar[style*="flex"] [data-n=clear]'); await page.click('.cx-toolbar[style*="flex"] [data-n=clear]'); await page.waitForTimeout(200);
  check("remove formatting: bold and colour are gone", await ed(`(e) => { let m = -1; e.state.doc.descendants((n) => { if (n.isText && n.text === "fett") m = n.marks.length; }); return m === 0; }`), "");

  // copy the link of a block
  await open(A);
  const hoverBlock = async (text) => { const box = await page.evaluate((t) => { const p = [...document.querySelectorAll(".cx-prose p")].find((x) => x.textContent === t); const r = p.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; }, text); await page.mouse.move(box.x, box.y); await page.mouse.move(box.x + 2, box.y + 1); await page.waitForTimeout(250); };
  await hoverBlock("Das Ziel"); await page.click(".cx-handle .cx-h-grip"); await page.waitForTimeout(200);
  const item = await page.$('.cx-menu :text("Copy link to this block")'); check("the block menu has “Copy link to this block”", !!item, ""); await item.click(); await page.waitForTimeout(300);
  const url = await page.evaluate(() => navigator.clipboard.readText());
  check("the link is an astratera-lore://open … ?block= address", /^astratera-lore:\/\/open\/[^/]+\/[\w-]+\?block=b_\w+&focus=0$/.test(url), url);
  const bid = (/block=(b_\w+)/.exec(url) || [])[1];
  check("the block carries that id", await ed(`(e, bid) => { let ok = false; e.state.doc.descendants((n) => { if (n.attrs && n.attrs.bid === bid && n.textContent === "Das Ziel") ok = true; }); return ok; }`, bid), "");
  // duplicate: the copy has no id
  await ed(`(e) => { let p = 0; e.state.doc.descendants((n, pos) => { if (n.textContent === "Das Ziel" && n.isTextblock) p = pos + 1; }); e.commands.setTextSelection(p); }`);
  await page.keyboard.press("Control+d"); await page.waitForTimeout(250);
  check("Duplicate does not copy the id", await ed(`(e) => { let n = 0, tot = 0; e.state.doc.descendants((x) => { if (x.isTextblock && x.textContent === "Das Ziel") { tot++; if (x.attrs.bid) n++; } }); return tot === 2 && n === 1; }`), "");

  // paste in B -> chip
  await open(B);
  await ed(`(e) => e.commands.setTextSelection(e.state.doc.content.size - 1)`);
  await page.evaluate((url) => { const dt = new DataTransfer(); dt.setData("text/plain", url); document.querySelector(".cx-prose").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, url); await page.waitForTimeout(900);
  const chip = await ed(`(e) => { let c = null; e.state.doc.descendants((n) => { if (n.type.name === "pageMention" && n.attrs.block) c = n.attrs; }); return c; }`);
  check("pasting the link makes a chip with page, block and the block's text", chip && chip.id === A && chip.block === bid && chip.blabel === "Das Ziel", JSON.stringify(chip));
  check("the chip shows “Source page › Das Ziel”", (await page.textContent(".cx-prose a.cx-mention.is-block")).includes("Source page") && (await page.textContent(".cx-prose a.cx-mention.is-block")).includes("Das Ziel"), "");

  // move the block inside A, then follow the link
  await open(A);
  await ed(`(e, bid) => { let from = -1, node; e.state.doc.descendants((n, pos) => { if (n.attrs && n.attrs.bid === bid) { from = pos; node = n; } }); const tr = e.state.tr.delete(from, from + node.nodeSize); tr.insert(tr.doc.content.size, node); e.view.dispatch(tr); }`, bid);
  await page.waitForTimeout(300); await open(B);
  await page.click(".cx-prose a.cx-mention.is-block"); await page.waitForFunction((A) => window.codexApp.view && window.codexApp.view.id === A, A); await page.waitForTimeout(700);
  check("following the link after the block was moved lands on it", await ed(`(e) => e.state.selection.$from.parent.textContent === "Das Ziel"`), "");

  // move the block to another page, then follow the link
  const moved = await page.evaluate(async ([A, C, bid]) => {
    const a = await window.cxApi.page(A), c = await window.cxApi.page(C); let blk = null;
    a.doc.content = a.doc.content.filter((n) => { if (n.attrs && n.attrs.bid === bid) { blk = n; return false; } return true; }); c.doc.content.push(blk);
    await window.cxApi.savePage(a); await window.cxApi.savePage(c); return !!blk;
  }, [A, C, bid]);
  await open(B); await page.click(".cx-prose a.cx-mention.is-block"); await page.waitForFunction((C) => window.codexApp.view && window.codexApp.view.id === C, C); await page.waitForTimeout(900);
  check("…and after it moved to ANOTHER page the link opens that page at the block", moved && await ed(`(e) => e.state.selection.$from.parent.textContent === "Das Ziel"`), "");

  // slash: link to a block of this page
  await open(A);
  await ed(`(e) => { e.commands.focus("end"); e.commands.insertContent({ type: "paragraph" }); }`); await page.keyboard.type("/link to a block"); await page.waitForTimeout(400); await page.keyboard.press("Enter");
  await page.waitForSelector(".cx-picker input"); await page.keyboard.type("innen"); await page.waitForTimeout(200); await page.keyboard.press("Enter"); await page.waitForTimeout(400);
  const c2 = await ed(`(e) => { let c = null; e.state.doc.descendants((n) => { if (n.type.name === "pageMention" && n.attrs.block) c = n.attrs; }); return c; }`);
  check("“/” › Link to a block of this page: pick a block, get a chip (and the block got an id)", c2 && c2.id === A && c2.blabel === "innen" && await ed(`(e, b) => { let ok = false; e.state.doc.descendants((n) => { if (n.attrs && n.attrs.bid === b && n.textContent === "innen") ok = true; }); return ok; }`, c2.block), JSON.stringify(c2));
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nblock links ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
