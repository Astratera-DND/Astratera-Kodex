/** Alt+R on a dialog scene ("Corvin:" + quote blocks), on single lines, in nested cards, and with a race that is not in the library. */
const path = require("path"), os = require("os"), fs = require("fs");
let chromium; try { ({ chromium } = require("playwright")); } catch (e) { console.log("playwright not installed – skipping"); process.exit(0); }
const { createServer } = require("../src/server");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-rscene-")); const srv = createServer({ workspaceDir: dir, rendererDir: path.join(__dirname, "..", "renderer"), token: "t" }); const port = await srv.listen(0);
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1400, height: 950 } })).newPage(); const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?token=t`); await page.waitForSelector(".cx-home");
  const P = (t) => ({ type: "paragraph", ...(t ? { content: [{ type: "text", text: t }] } : {}) });
  const Q = (...ls) => ({ type: "blockquote", content: ls.map(P) });
  const mk = (pg) => page.evaluate(async (pg) => { pg = { id: crypto.randomUUID(), kind: "page", parentId: null, type: "page", tags: [], props: [], relations: [], doc: { type: "doc", content: [{ type: "paragraph" }] }, ...pg }; await fetch("/api/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); return pg.id; }, pg);
  const get = (id) => page.evaluate(async (id) => (await fetch("/api/page/" + id)).json(), id);
  const toast = () => page.evaluate(() => [...document.querySelectorAll(".cx-toast")].map((t) => t.textContent).join(" | "));
  const R = await mk({ title: "Corvin", type: "npc" }), Pn = await mk({ title: "Perrin", type: "npc" }), O = await mk({ title: "Orlo", type: "npc" });
  const T = (t, ...rest) => ({ type: "toggle", attrs: { open: true, level: 0 }, content: [P(t), ...rest] });
  const scene = () => ({ type: "doc", content: [P("Ein Stormborn, der spielt"), { type: "pageCard", attrs: { id: R, mode: "name" } }, { type: "pageCard", attrs: { id: Pn, mode: "name" } }, { type: "pageCard", attrs: { id: O, mode: "name" } },
    T("Begrüßung", P("Corvin:"), Q("Setzt euch dazu! Die Getränke schmecken nach Öl.", "Wir sind (Spare Parts)"), P("Perrin:"), Q("Tut uns sehr leid"), P("Corvin:"), Q("Aber ganz egal wie weh es tut,", "wir gehen erst"), P("Die Zuhörer lachen.")), P("Und die Truppe spielt.")] });
  const open = async (id) => { await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage("home"); await new Promise((r) => setTimeout(r, 250)); window.codexApp.openPage(id); }, id); await page.waitForSelector(".cx-prose"); await page.waitForTimeout(900); };
  const sel = (a, z) => page.evaluate(([a, z]) => { const ed = window.codexApp.view.editor; let from = -1, to = -1; ed.state.doc.descendants((n, pos) => { if (n.isText) { if (from < 0 && n.text.includes(a)) from = pos + n.text.indexOf(a); if (n.text.includes(z)) to = pos + n.text.indexOf(z) + z.length; } }); ed.commands.focus(); ed.commands.setTextSelection({ from, to }); }, [a, z]);
  const snap = () => page.evaluate(() => { const ed = window.codexApp.view.editor; const out = []; ed.state.doc.descendants((n) => { if (n.isTextblock) { out.push(n.content.content.map((c) => c.type.name === "pageMention" ? "[@" + c.attrs.label + "]" : c.text).join("")); return false; } }); return out; });
  const alt = async () => { await page.keyboard.press("Alt+r"); await page.waitForTimeout(1300); };
  const L1 = await mk({ title: "Liminal Gate", type: "location", doc: scene() }); await open(L1);

  // the Dialog sections of the open editor: [{ who, lines, before }] (before = the text block right above the section)
  const dialogs = () => page.evaluate(() => { const ed = window.codexApp.view.editor; const out = []; ed.state.doc.descendants((n, pos) => { if (n.type.name === "toggle" && n.attrs.role === "dialog") { const $p = ed.state.doc.resolve(pos); const prev = $p.nodeBefore; out.push({ who: n.attrs.who, kkey: n.attrs.kkey, text: n.textContent, before: prev ? prev.textContent : "" }); return false; } }); return out; });
  // 1. the whole scene: every speaker's lines become a Dialog section where they are, assigned to that NPC – nothing moves to the NPC pages, nothing is asked
  await sel("Corvin:", "wir gehen erst"); await alt();
  let s = await snap(); let d = await dialogs();
  check("scene: three Dialog sections, in place", d.length === 3 && /Setzt euch dazu/.test(d[0].text) && /Tut uns sehr leid/.test(d[1].text) && /wir gehen erst/.test(d[2].text), JSON.stringify(d));
  check("scene: each one is assigned to its speaker", d.length === 3 && d[0].who === R && d[1].who === Pn && d[2].who === R && d.every((x) => /^d_/.test(x.kkey || "")), JSON.stringify(d));
  check("scene: the 'Name:' lines are replaced by the speaker of the section", !s.some((x) => /^(\[@)?(Corvin|Perrin)\]?:$/.test(x)), s.join(" / "));
  check("scene: the text around it is untouched", s.includes("Die Zuhörer lachen.") && s.includes("Und die Truppe spielt.") && s.includes("Begrüßung"), s.join(" / "));
  check("scene: no 'who is speaking' question", (await page.$$(".cx-at-menu")).length === 0 && (await page.$$(".cx-picker")).length === 0, "");
  check("scene: the toast says what happened", /3 spoken lines → Dialog sections · Corvin, Perrin/.test(await toast()), await toast());
  check("scene: the section shows its speaker", (await page.$$eval(".cx-toggle[data-who] > .cx-toggle-who", (e) => e.map((x) => x.lastChild.textContent.trim()))).join() === "Corvin,Perrin,Corvin", (await page.$$eval(".cx-toggle-who", (e) => e.map((x) => x.textContent.trim()))).join());
  await page.waitForTimeout(900);
  check("scene: nothing was written to the NPC pages", !/Tut uns/.test(JSON.stringify((await get(Pn)).doc)) && !/Setzt euch/.test(JSON.stringify((await get(R)).doc)), "");

  // 2. only the quote of one speaker: a Dialog section right there, assigned by the label above
  await page.evaluate(async ([id, doc]) => { const pg = await (await fetch("/api/page/" + id)).json(); pg.doc = doc; await fetch("/api/page/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); }, [L1, scene()]); await open(L1);
  await sel("Tut uns", "sehr leid"); await alt();
  s = await snap(); d = await dialogs();
  check("one quote: a Dialog section assigned to Perrin, where the line was", d.length === 1 && d[0].who === Pn && /Tut uns sehr leid/.test(d[0].text) && s.indexOf("Tut uns sehr leid") > s.indexOf("Wir sind (Spare Parts)") && s.indexOf("Tut uns sehr leid") < s.indexOf("Aber ganz egal wie weh es tut,"), JSON.stringify(d) + s.join(" / "));
  check("one quote: no question asked, the other lines are untouched", (await page.$$(".cx-at-menu")).length === 0 && s.filter((x) => x === "Corvin:").length === 2, s.join(" / "));

  // 3. a few words inside a quote block line: the quote is meant
  await page.evaluate(async ([id, doc]) => { const pg = await (await fetch("/api/page/" + id)).json(); pg.doc = doc; await fetch("/api/page/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); }, [L1, scene()]); await open(L1);
  await sel("wir gehen", "gehen erst"); await alt();
  d = await dialogs(); check("part of a quote line: the whole quote becomes Corvin's Dialog section", d.length === 1 && d[0].who === R && /wir gehen erst/.test(d[0].text) && /Aber ganz egal/.test(d[0].text), JSON.stringify(d));

  // 3b. the label and its quote selected together (what the DM does most)
  await page.evaluate(async ([id, doc]) => { const pg = await (await fetch("/api/page/" + id)).json(); pg.doc = doc; await fetch("/api/page/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); }, [L1, scene()]); await open(L1);
  await sel("Perrin:", "sehr leid"); await alt();
  s = await snap(); d = await dialogs(); check("label + quote: one Dialog section assigned to Perrin", d.length === 1 && d[0].who === Pn && /Tut uns sehr leid/.test(d[0].text) && !s.includes("Perrin:"), JSON.stringify(d) + s.join(" / "));

  // 4. just the name line
  await page.evaluate(async ([id, doc]) => { const pg = await (await fetch("/api/page/" + id)).json(); pg.doc = doc; await fetch("/api/page/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); }, [L1, scene()]); await open(L1);
  const h = await page.evaluateHandle(() => [...document.querySelectorAll(".ProseMirror p")].filter((p) => p.textContent === "Perrin:")[0]); await h.asElement().click({ clickCount: 3 }); await alt();
  s = await snap(); check("just 'Perrin:' selected: it becomes a mention", s.includes("[@Perrin]:"), s.join(" / "));

  // 5. an unlabelled quote on a location: asked whose it is; closing the question must not freeze anything
  await page.evaluate(async ([id, doc]) => { const pg = await (await fetch("/api/page/" + id)).json(); pg.doc = doc; await fetch("/api/page/" + id, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pg) }); }, [L1, { type: "doc", content: [P("Corvin kam herein."), Q("Wer stört?"), { type: "pageCard", attrs: { id: R, mode: "name" } }] }]); await open(L1);
  await sel("Wer stört", "Wer stört"); await page.keyboard.press("Alt+r"); await page.waitForSelector(".cx-at-menu"); await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  check("closing the 'whose lines' question leaves the text alone", (await snap()).includes("Wer stört?"), (await snap()).join(" / "));
  await sel("Corvin kam", "Corvin"); await alt(); s = await snap(); check("…and the next Alt+R still works", s[0].startsWith("[@Corvin]"), s.join(" / "));
  await page.keyboard.type("x"); await page.waitForTimeout(100); check("…and typing still works", (await snap())[0].endsWith("x") || (await snap()).join().includes("x"), (await snap()).join(" / "));

  // 6. nested cards: NPC card inside two location cards; the race is not in the library → create it
  const npc = await mk({ title: "Helix", type: "npc", doc: { type: "doc", content: [P("Rasse: Ironborn"), P("Ein Wächter.")] } });
  const l3 = await mk({ title: "Ebene3", type: "location", doc: { type: "doc", content: [{ type: "pageCard", attrs: { id: npc, mode: "full" } }] } });
  const l2 = await mk({ title: "Ebene2", type: "location", doc: { type: "doc", content: [{ type: "pageCard", attrs: { id: l3, mode: "full" } }] } });
  const l1 = await mk({ title: "Ebene1", type: "location", doc: { type: "doc", content: [{ type: "pageCard", attrs: { id: l2, mode: "full" } }] } });
  await page.evaluate(async (id) => { await window.cx.reloadPages(); window.codexApp.openPage(id); }, l1); await page.waitForTimeout(2500);
  check("three editors are nested", (await page.$$(".ProseMirror")).length === 4, String((await page.$$(".ProseMirror")).length));
  const pms = await page.$$(".ProseMirror"); await pms[pms.length - 1].click(); await page.keyboard.press("End"); await page.keyboard.press("Alt+r"); await page.waitForSelector(".cx-at-menu");
  check("unknown race: the DM is offered to create the Folk page", /Create Folk page/.test(await page.textContent(".cx-at-menu")), "");
  await page.click(".cx-menu-item:has-text('Create Folk page')"); await page.waitForTimeout(1500);
  const fk = await page.evaluate(() => [...window.cx.pages.values()].filter((p) => p.type === "folk" && p.title === "Ironborn").length); check("the Folk page exists once", fk === 1, String(fk));
  const hx = await get(npc); check("the race was set on the NPC inside the nested cards", (hx.relations || []).some((r) => r.name === "Race" && r.title === "Ironborn"), JSON.stringify(hx.relations));
  check("the line left the text", !/Rasse/.test(JSON.stringify(hx.doc)) && /Wächter/.test(JSON.stringify(hx.doc)), JSON.stringify(hx.doc));
  // 7. a page title with a hyphen used to crash the name search (an invalid regexp): nothing happened at all
  await mk({ title: "Bio-Drone", type: "monster" }); await mk({ title: "Re-Entry Port", type: "location" });
  const Rn = await mk({ title: "Zeno", type: "npc", doc: { type: "doc", content: [P("Rasse: Ironborn"), P("Alter: 40 Jahre"), P("Ein Freund von Perrin.")] } });
  await page.evaluate(async () => { await window.cx.reloadPages(); window.codexApp.openPage("home"); await new Promise((r) => setTimeout(r, 250)); }); await open(Rn);
  const px = await page.$(".cx-prose p"); await px.click({ clickCount: 3 }); await alt();
  const zeno = await get(Rn); check("hyphenated titles elsewhere: the whole 'Rasse: Ironborn' line still resolves (race set, line gone)", (zeno.relations || []).some((r) => r.name === "Race" && r.title === "Ironborn") && !/Rasse/.test(JSON.stringify(zeno.doc)), JSON.stringify(zeno.relations) + (await toast()));
  await page.keyboard.press("Control+a"); await alt(); check("…and names in the rest link (Perrin)", /pageMention/.test(JSON.stringify((await get(Rn)).doc)) || (await snap()).some((x) => x.includes("[@Perrin]")), (await snap()).join(" / "));
  check("no page errors", errs.length === 0, errs.join(" | "));
  await b.close(); await srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : "\nresolve scene ok"); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
