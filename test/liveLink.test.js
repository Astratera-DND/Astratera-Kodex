/** Live links (store): marked blocks on a page feed a timeline event / lore entry when the page is saved. */
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const { Workspace } = require("../src/store"); const X = require("../src/xlink");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const P = (x, a) => ({ type: "paragraph", ...(a ? { attrs: a } : {}), content: x ? [{ type: "text", text: x }] : [] });
const LI = (x) => ({ type: "listItem", content: [P(x)] });
const UL = (items, a) => ({ type: "bulletList", ...(a ? { attrs: a } : {}), content: items.map(LI) });
const sec = (role, ...b) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(role), ...b] });
const fresh = () => new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-live-"))).init();
const mkPage = (w, doc) => { const id = crypto.randomUUID(); w.savePage({ id, kind: "page", title: "Die Aurelier", type: "folk", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: doc }, createdAt: "x", updatedAt: "x" }); return id; };
const marked = (key) => [P("980-900 Jahre - Druck", { xlink: key }), UL(["Zogen sich zurück", "Erklären sich für unabhängig"], { xlink: key })];

t("history: editing the marked text updates the event (time, title, body); an unchanged text does not overwrite manual edits", () => {
  const w = fresh(); const id = crypto.randomUUID(); const key = X.keyOf("tl", id);
  const blocks0 = [P("980-900 Jahre - Druck"), UL(["Zogen sich zurück", "Erklären sich für unabhängig"])]; const h0 = X.hash(blocks0);
  w.addEvent({ id, timeline: "history", title: "Druck", at: -980, to: -900, doc: { type: "doc", content: [blocks0[1]] }, origin: { page: "P", lane: "track", link: true, h: h0 } });
  const pid = mkPage(w, [sec("history", ...marked(key))]); w.updateEvent(id, { origin: { page: pid, quote: "", lane: "track", link: true, h: h0 } });
  const pg = w.getPage(pid); w.updateEvent(id, { title: "Manuell" }); w.savePage(pg); // same text: manual edit stays
  assert.strictEqual(w.timelineData().events.find((e) => e.id === id).title, "Manuell");
  pg.doc.content[0].content[2].content.push(LI("Kompletter Außenkontakt verloren")); pg.doc.content[0].content[1].content[0].text = "960-900 Jahre - Druck II"; w.savePage(pg);
  const ev = w.timelineData().events.find((e) => e.id === id);
  assert.deepStrictEqual([ev.at, ev.to, ev.title], [-960, -900, "Druck II"]); assert.ok(/Außenkontakt/.test(ev.text) && /Zogen/.test(ev.text)); assert.strictEqual(ev.doc.content[0].type, "bulletList"); assert.strictEqual(ev.doc.content[0].content.length, 3);
  assert.notStrictEqual(ev.origin.h, h0); assert.strictEqual(ev.origin.lane, "track");
});
t("culture: the formatted text follows the page", () => {
  const w = fresh(); const id = crypto.randomUUID(); const key = X.keyOf("lore", id);
  const blocks = [P("Sie ehren die Toten."), UL(["Wind", "Feuer"])]; const e = w.addLore({ id, title: "Riten", doc: { type: "doc", content: blocks }, page: "x", link: true, h: X.hash(blocks) });
  const pid = mkPage(w, [sec("culture", { ...blocks[0], attrs: { xlink: key } }, { ...blocks[1], attrs: { xlink: key } })]); w.updateLore(id, { page: pid });
  const pg = w.getPage(pid); pg.doc.content[0].content[1].content[0].marks = [{ type: "bold" }]; pg.doc.content[0].content[1].content[0].text = "Sie ehren alle Toten."; w.savePage(pg);
  const en = w.loreEntries().find((x) => x.id === id); assert.ok(/alle Toten/.test(en.text)); assert.strictEqual(en.doc.content[0].content[0].marks[0].type, "bold"); assert.strictEqual(en.title, "Riten"); assert.ok(en.link && en.h);
  assert.ok(!JSON.stringify(en.doc).includes("xlink"));
});
t("a mark without a live entry, or from a copy on another page, is ignored; deleting the entry leaves the page alone", () => {
  const w = fresh(); const id = crypto.randomUUID(); const key = X.keyOf("lore", id);
  const pid = mkPage(w, [sec("culture", P("a", { xlink: key }), P("b", { xlink: "tl:ghost" }))]); assert.strictEqual(w.loreEntries().length, 0);
  const e = w.addLore({ id, title: "T", text: "a", page: "OTHER", link: true, h: "zz" }); const pg = w.getPage(pid); pg.doc.content[0].content[1].content[0].text = "changed"; w.savePage(pg);
  assert.strictEqual(w.loreEntries()[0].text, "a", "page differs: not the source"); w.deleteLore(id); assert.strictEqual(w.loreEntries().length, 0); assert.ok(JSON.stringify(w.getPage(pid).doc).includes("xlink"));
});
t("a broken link never stops a save", () => { const w = fresh(); const pid = mkPage(w, [sec("history", P("x", { xlink: "tl:nope" }))]); assert.ok(w.getPage(pid)); });
console.log(n + " live link checks passed");
