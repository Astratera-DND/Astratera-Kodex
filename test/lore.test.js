/** Culture lore: store (marked entries), live Culture sections, categories, search. */
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path");
const { Workspace } = require("../src/store"); const L = require("../src/lore");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const P = (x) => ({ type: "paragraph", content: [{ type: "text", text: x }] });
const sec = (role, title, ...b) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...b] });
const fresh = () => new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-lore-"))).init();

t("entries are normalised and persisted", () => {
  const w = fresh(); const e = w.addLore({ title: "  The   burial rite ", text: "Line one\r\nLine two", page: "p1", quote: "Line one" });
  assert.strictEqual(e.title, "The burial rite"); assert.ok(e.id && e.createdAt); assert.strictEqual(e.text, "Line one\nLine two");
  const w2 = new Workspace(w.dir); assert.deepStrictEqual(w2.loreEntries().map((x) => x.id), [e.id]);
  assert.strictEqual(L.normalizeEntry({ text: "x" }).title, "Untitled");
});
t("edit and delete", () => {
  const w = fresh(); const e = w.addLore({ title: "A", text: "t" }); const u = w.updateLore(e.id, { title: "B", text: "new" });
  assert.strictEqual(u.title, "B"); assert.strictEqual(u.createdAt, e.createdAt); assert.strictEqual(w.updateLore("nope", {}), null);
  assert.strictEqual(w.deleteLore(e.id).id, e.id); assert.strictEqual(w.loreEntries().length, 0); assert.strictEqual(w.deleteLore(e.id), null);
});
t("Culture sections of all pages are read live (empty ones left out, other roles ignored)", () => {
  const w = fresh();
  const mk = (title, type, doc) => { const id = require("crypto").randomUUID(); w.savePage({ id, kind: "page", title, type, parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: doc }, createdAt: "x", updatedAt: "x" }); return id; };
  const a = mk("Aurelians", "folk", [sec("culture", "Culture", P("They honour the dead."), P("Second line.")), sec("history", "History", P("old"))]);
  mk("Empty", "folk", [sec("culture", "Culture", P(""))]); mk("Nowhere", "city", [sec("appearance", "Looks", P("x"))]);
  const d = w.loreData(); assert.strictEqual(d.sections.length, 1); const s = d.sections[0];
  assert.strictEqual(s.id, `sec:${a}:0`); assert.strictEqual(s.page, a); assert.ok(/honour the dead\.\s+Second line\./.test(s.text), s.text);
});
t("categories and search", () => {
  assert.strictEqual(L.categoryOf("folk"), "folk"); assert.strictEqual(L.categoryOf("planet"), "place"); assert.strictEqual(L.categoryOf("city"), "place"); assert.strictEqual(L.categoryOf("npc"), "other"); assert.strictEqual(L.categoryOf(""), "other");
  const it = { title: "Bestattungsritus", text: "Die Toten werden verbrannt", pageTitle: "Äther-Volk" };
  assert.ok(L.matches(it, "")); assert.ok(L.matches(it, "toten verbrannt")); assert.ok(L.matches(it, "ather")); assert.ok(!L.matches(it, "toten wasser"));
  assert.deepStrictEqual(L.textToDoc("a\n\nb").content.length, 2);
});
console.log(n + " lore checks passed");
