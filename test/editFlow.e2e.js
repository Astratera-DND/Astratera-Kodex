/** Editing flow: several lines into a toggle (Ctrl+Shift+7, Tab), lists by Tab, a collapsed toggle is selected as a whole, block buttons in the selection toolbar, the gutter handle inside sections, dragging a section by its bar. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-edit-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", content: t ? [{ type: "text", text: t }] : [] });
  const LI = (t, ...more) => ({ type: "listItem", content: [P(t), ...more] }); const UL = (...items) => ({ type: "bulletList", content: items });
  const T = (attrs, title, ...body) => ({ type: "toggle", attrs: { open: true, level: 0, ...attrs }, content: [P(title), ...body] });
  const id = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Edit", type: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; });
  await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(500);
  const setDoc = async (content) => { await page.evaluate((c) => window.codexApp.view.editor.commands.setContent({ type: "doc", content: c }, true), content); await page.waitForTimeout(250); };
  const sel = (a, z) => page.evaluate(async ([a, z]) => { const ed = window.codexApp.view.editor; let from = -1, to = -1; ed.state.doc.descendants((n, pos) => { if (n.isText) { if (from < 0 && n.text.includes(a)) from = pos + n.text.indexOf(a); if (n.text.includes(z)) to = pos + n.text.indexOf(z) + z.length; } }); ed.commands.focus(); ed.commands.setTextSelection({ from, to }); await new Promise((r) => setTimeout(r, 120)); ed.commands.setTextSelection({ from, to }); }, [a, z]);
  const shape = () => page.evaluate(() => { const w = (n) => (n.isText ? n.text : n.type.name === "paragraph" ? "p(" + n.textContent + ")" : n.type.name + (n.attrs.indent ? "+" + n.attrs.indent : "") + "[" + n.content.content.map(w).join(",") + "]"); return window.codexApp.view.editor.state.doc.content.content.map(w).join(" "); });
  const key = async (k) => { await page.waitForTimeout(80); await page.keyboard.press(k); await page.waitForTimeout(200); };

  // 1. Ctrl+Shift+7 over a line and the list below it
  const ketten = () => [P("Die Ketten-Methode"), UL(LI("eine Konditionierung"), LI("Aether durch Angst greifen", UL(LI("Psychische Leere")))), P("danach")];
  await setDoc(ketten()); await sel("Die Ketten", "Psychische Leere"); await key("Control+Shift+7");
  check("Ctrl+Shift+7: the first line is the title, the selected lines below go inside", (await shape()) === "toggle[p(Die Ketten-Methode),bulletList[listItem[p(eine Konditionierung)],listItem[p(Aether durch Angst greifen),bulletList[listItem[p(Psychische Leere)]]]]] p(danach)", await shape());
  // 2. the same from the toolbar
  await setDoc(ketten()); await sel("Die Ketten", "Psychische Leere"); await page.waitForSelector('.cx-toolbar[style*="flex"] [data-b=toggle]');
  check("the selection toolbar has block buttons", (await page.$$eval('.cx-toolbar[style*="flex"] [data-b]', (e) => e.map((x) => x.dataset.b))).join() === "toggle,bullet,numbered,todo,quote,h2,text", "");
  await page.click('.cx-toolbar[style*="flex"] [data-b=toggle]'); await page.waitForTimeout(250);
  check("toolbar ▸: the same result", /^toggle\[p\(Die Ketten-Methode\),bulletList\[/.test(await shape()), await shape());
  await setDoc([P("eins"), P("zwei")]); await sel("eins", "zwei"); await page.click('.cx-toolbar[style*="flex"] [data-b=bullet]'); await page.waitForTimeout(200);
  check("toolbar •: a bulleted list", (await shape()) === "bulletList[listItem[p(eins)],listItem[p(zwei)]]", await shape());
  // 3. Tab: a list below a toggle goes into it (cursor in the first item / several items selected)
  await setDoc([T({}, "Titel"), UL(LI("a"), LI("b")), P("x")]); await sel("a", "a"); await key("Tab");
  check("Tab in the first item: it goes into the toggle above", (await shape()) === "toggle[p(Titel),bulletList[listItem[p(a)]]] bulletList[listItem[p(b)]] p(x)", await shape());
  await sel("b", "b"); await key("Tab"); await page.keyboard.press("End"); await page.keyboard.type("!");
  check("…and the next item joins the same list (cursor stays in it)", (await shape()) === "toggle[p(Titel),bulletList[listItem[p(a)],listItem[p(b!)]]] p(x)", await shape());
  await setDoc([T({}, "Titel"), UL(LI("a"), LI("b")), P("x")]); await sel("a", "b"); await key("Tab");
  check("Tab with all items selected: the whole list goes into the toggle", (await shape()) === "toggle[p(Titel),bulletList[listItem[p(a)],listItem[p(b)]]] p(x)", await shape());
  await setDoc([T({ open: false }, "Titel"), P("eins"), UL(LI("a"), LI("b")), P("zwei"), P("x")]); await sel("eins", "zwei"); await key("Tab");
  check("Tab with several lines selected: all of them go into the toggle (it opens)", (await shape()) === "toggle[p(Titel),p(eins),bulletList[listItem[p(a)],listItem[p(b)]],p(zwei)] p(x)" && (await page.evaluate(() => window.codexApp.view.editor.state.doc.firstChild.attrs.open)), await shape());
  await setDoc([T({}, "Titel"), UL(LI("a"), LI("b"))]); await sel("b", "b"); await key("Tab");
  check("Tab in a later item still nests it under the item above", (await shape()) === "toggle[p(Titel)] bulletList[listItem[p(a),bulletList[listItem[p(b)]]]]", await shape());
  await setDoc([P("Text"), UL(LI("a"), LI("b"))]); await sel("a", "a"); await key("Tab");
  check("Tab in the first item under plain text: the list is indented one level", (await shape()) === "p(Text) bulletList+1[listItem[p(a)],listItem[p(b)]]", await shape());
  await key("Shift+Tab"); check("…and Shift+Tab takes it back", (await shape()) === "p(Text) bulletList[listItem[p(a)],listItem[p(b)]]", await shape());
  // 4. a collapsed toggle: its title selected = the whole toggle
  await setDoc([P("oben"), T({ open: false }, "Zu", P("versteckt 1"), P("versteckt 2")), P("unten")]); await sel("Zu", "Zu");
  const grown = await page.evaluate(() => { const ed = window.codexApp.view.editor; ed.view.dom.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })); const s = ed.state.selection; return { node: !!s.node && s.node.type.name, text: s.content().content.textBetween(0, s.content().content.size, " ") }; });
  check("copy of a collapsed toggle's title takes the folded lines with it", grown.node === "toggle" && /versteckt 1/.test(grown.text) && /versteckt 2/.test(grown.text), JSON.stringify(grown));
  await sel("Zu", "Zu"); await key("Delete");
  check("Delete removes the collapsed toggle with its content", (await shape()) === "p(oben) p(unten)", await shape());
  await setDoc([P("oben"), T({ open: true }, "Offen", P("sichtbar")), P("unten")]); await sel("Offen", "Offen"); await key("Delete");
  check("an open toggle keeps its content when only the title is deleted", /sichtbar/.test(await shape()), await shape());
  // 4b. Ctrl+Shift+arrows step into and out of an open section
  await setDoc([P("oben"), T({ role: "history" }, "Historie", P("innen")), P("unten")]); await sel("unten", "unten"); await key("Control+Shift+ArrowUp");
  check("Ctrl+Shift+↑ below a section: the line becomes its last line", (await shape()) === "p(oben) toggle[p(Historie),p(innen),p(unten)]", await shape());
  await key("Control+Shift+ArrowUp"); await key("Control+Shift+ArrowUp");
  check("…and at the first line it steps out above the section", (await shape()) === "p(oben) p(unten) toggle[p(Historie),p(innen)]", await shape());
  await key("Control+Shift+ArrowDown");
  check("Ctrl+Shift+↓ above a section: the line becomes its first line", (await shape()) === "p(oben) toggle[p(Historie),p(unten),p(innen)]", await shape());
  await key("Control+Shift+ArrowDown"); await key("Control+Shift+ArrowDown"); await page.keyboard.press("End"); await page.keyboard.type("!");
  check("…and at the last line it steps out below (the cursor travels with it)", (await shape()) === "p(oben) toggle[p(Historie),p(innen)] p(unten!)", await shape());
  // 5. gutter: left of a line inside a section the handle belongs to that line
  await setDoc([T({ role: "history" }, "Historie", P("Zeile eins"), P("Zeile zwei"), T({ role: "dialog" }, "Dialog", P("innen"))), P("nachher")]);
  const rectOf = (txt) => page.evaluate((txt) => { const p = [...document.querySelectorAll(".cx-prose p")].find((x) => x.textContent === txt); const r = p.getBoundingClientRect(); return { left: r.left, top: r.top, bottom: r.bottom, right: r.right, mid: (r.top + r.bottom) / 2 }; }, txt);
  const z2 = await rectOf("Zeile zwei"); await page.mouse.move(z2.left + 40, z2.mid); await page.waitForTimeout(120);
  for (let x = z2.left + 30; x > z2.left - 45; x -= 6) await page.mouse.move(x, z2.mid); await page.waitForTimeout(350);
  const hd = await page.evaluate(() => { const h = [...document.querySelectorAll(".cx-handle")].find((x) => x.style.display !== "none"); return h ? h.getBoundingClientRect().top : null; });
  check("moving left to the gutter keeps the handle on that line", hd != null && Math.abs(hd - z2.top) < 8, JSON.stringify({ hd, z2 }));
  // 6. the bar of a section drags the whole section; the line shows where it lands
  check("sections have a drag bar", (await page.$$(".cx-toggle[data-role] > .cx-toggle-bar:not([hidden])")).length === 2 && (await page.$$(".cx-toggle:not([data-role]) > .cx-toggle-bar:not([hidden])")).length === 0, "");
  const bar = await page.$eval('.cx-toggle[data-role="dialog"] > .cx-toggle-bar', (x) => { const r = x.getBoundingClientRect(); return { x: r.left + 4, y: r.top + 12 }; }); const after = await rectOf("nachher");
  await page.mouse.move(bar.x, bar.y); await page.mouse.down(); await page.mouse.move(bar.x + 10, bar.y + 10, { steps: 3 }); await page.mouse.move(after.left + 60, after.bottom - 3, { steps: 8 }); await page.waitForTimeout(150);
  const lineShown = await page.evaluate(() => { const l = document.querySelector(".cx-dropline"); return l && l.style.display !== "none"; });
  await page.mouse.up(); await page.waitForTimeout(400);
  check("while dragging a line shows where the block lands", lineShown, "");
  check("the nested section was moved out with its content", (await shape()) === "toggle[p(Historie),p(Zeile eins),p(Zeile zwei)] p(nachher) toggle[p(Dialog),p(innen)]", await shape());
  // 7. dropping on the lower half of a section title = first line inside
  const eins = await rectOf("Zeile eins"); const hist = await rectOf("Historie");
  await page.mouse.move(eins.left + 40, eins.mid); await page.waitForTimeout(150); await page.mouse.move(eins.left - 20, eins.mid, { steps: 4 }); await page.waitForTimeout(200);
  const grip = await page.evaluate(() => { const h = [...document.querySelectorAll(".cx-handle")].find((x) => x.style.display !== "none"); const g = h.querySelector(".cx-h-grip").getBoundingClientRect(); return { x: g.left + g.width / 2, y: g.top + g.height / 2 }; });
  const nach = await rectOf("nachher"); await page.mouse.move(nach.left + 30, nach.mid); await page.waitForTimeout(200); await page.mouse.move(nach.left - 20, nach.mid, { steps: 4 }); await page.waitForTimeout(250);
  const grip2 = await page.evaluate(() => { const h = [...document.querySelectorAll(".cx-handle")].find((x) => x.style.display !== "none"); const g = h.querySelector(".cx-h-grip").getBoundingClientRect(); return { x: g.left + g.width / 2, y: g.top + g.height / 2 }; }); void grip;
  await page.mouse.move(grip2.x, grip2.y); await page.mouse.down(); await page.mouse.move(grip2.x + 8, grip2.y - 8, { steps: 3 }); await page.mouse.move(hist.left + 80, hist.bottom - 2, { steps: 8 }); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(400);
  check("a line dropped on the lower half of a section title becomes its first line", (await shape()).startsWith("toggle[p(Historie),p(nachher),p(Zeile eins),p(Zeile zwei)]"), await shape());
  // 8. dropping below the last line with the pointer left of it = behind the section
  const eins2 = await rectOf("nachher"); await page.mouse.move(eins2.left + 30, eins2.mid); await page.waitForTimeout(200); await page.mouse.move(eins2.left - 20, eins2.mid, { steps: 4 }); await page.waitForTimeout(250);
  const grip3 = await page.evaluate(() => { const h = [...document.querySelectorAll(".cx-handle")].find((x) => x.style.display !== "none"); const g = h.querySelector(".cx-h-grip").getBoundingClientRect(); return { x: g.left + g.width / 2, y: g.top + g.height / 2 }; });
  const zwei = await rectOf("Zeile zwei");
  await page.mouse.move(grip3.x, grip3.y); await page.mouse.down(); await page.mouse.move(grip3.x + 8, grip3.y + 8, { steps: 3 }); await page.mouse.move(zwei.left - 20, zwei.bottom - 2, { steps: 8 }); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(400);
  check("dropped on the last line with the pointer left of it: behind the section", (await shape()).startsWith("toggle[p(Historie),p(Zeile eins),p(Zeile zwei)] p(nachher)"), await shape());
  // 9. every block with a coloured band can be dragged by it: embedded page cards, timeline / lore links (all linked blocks together)
  const npc = await page.evaluate(async () => { const pg = { id: crypto.randomUUID(), kind: "page", title: "Corvin", type: "npc", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Gruff." }] }] } }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); await window.cx.reloadPages(); return pg.id; });
  const evId = await page.evaluate(async () => { const tl = window.cx.tl.timelines.find((t) => t.kind === "history"); const ev = await window.cx.saveEvent({ timeline: tl.id, track: tl.tracks[0].id, title: "Druck", at: -900, to: -800, pages: [] }); return ev.id; });
  await setDoc([P("erste"), { type: "pageCard", attrs: { id: npc, mode: "full" } }, P("zweite"), { ...P("Link A"), attrs: { xlink: "tl:" + evId } }, { ...UL(LI("Link B")), attrs: { xlink: "tl:" + evId } }, P("dritte")]); await page.waitForTimeout(700);
  const bandDrag = async (selector, toText, dy = -3) => { // hover the band of `selector`, drag the grip to the lower edge of the paragraph `toText`
    const r = await page.$eval(selector, (x) => { const b = x.getBoundingClientRect(); return { x: b.left, y: b.top + Math.min(40, b.height / 2) }; });
    await page.mouse.move(r.x + 40, r.y); await page.mouse.move(r.x + 2, r.y, { steps: 4 }); await page.waitForTimeout(250);
    const g = await page.evaluate(() => { const e = document.querySelector(".cx-bandgrip"); if (!e || e.style.display === "none") return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + 10 }; }); if (!g) return false;
    const t = await rectOf(toText); await page.mouse.move(g.x, g.y); await page.mouse.down(); await page.mouse.move(g.x + 8, g.y + 8, { steps: 3 }); await page.mouse.move(t.left + 60, t.bottom + dy, { steps: 8 }); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(400); return true;
  };
  check("hovering the band of an embedded card shows the grip", await bandDrag(".cx-pcard", "dritte") !== false, "");
  const order = () => page.evaluate(() => window.codexApp.view.editor.state.doc.content.content.map((n) => n.type.name === "pageCard" ? "CARD" : n.textContent.slice(0, 8)).join(" | "));
  check("the card moved behind 'dritte' with a drag by its band", (await order()) === "erste | zweite | Link A | Link B | dritte | CARD", await order());
  check("…and is still a card of that NPC", (await page.evaluate(() => window.codexApp.view.editor.state.doc.lastChild.attrs.id)) === npc, "");
  await bandDrag(".cx-xl", "erste", 3);
  check("the band of a timeline link moves ALL its linked blocks together", (await order()) === "erste | Link A | Link B | zweite | dritte | CARD", await order());
  check("…they are still linked", (await page.evaluate((id) => { let n = 0; window.codexApp.view.editor.state.doc.descendants((x) => { if (x.attrs && x.attrs.xlink === "tl:" + id) n++; }); return n; }, evId)) === 2, "");
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nedit flow ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
