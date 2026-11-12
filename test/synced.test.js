/** Synced blocks at the store level: create/save/versioning, references, search text, delete protection, helpers. */
const assert = require("assert"); const fs = require("fs"); const os = require("os"); const path = require("path");
const { Workspace } = require("../src/store"); const { refsOf, expandSynced } = require("../src/synced"); const { docText } = require("../src/docText");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.message); process.exitCode = 1; } };
const P = (x) => ({ type: "paragraph", content: [{ type: "text", text: x }] });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-sync-")); const ws = new Workspace(dir).init();
const page = (id, content, extra = {}) => ws.savePage({ id, title: id, kind: "page", type: "page", doc: { type: "doc", content }, ...extra });

const b = ws.createSynced({ doc: { type: "doc", content: [P("Kessel contact: Mara, harbour office")] }, name: "Mara" });
t("create stores a block with an id", () => assert.ok(b.id && ws.getSynced(b.id).name === "Mara"));
page("a", [P("one"), { type: "sharedBlock", attrs: { id: b.id } }]); page("b", [{ type: "sharedBlock", attrs: { id: b.id } }]); page("c", [P("none")]);
t("pages record which blocks they use (index meta)", () => assert.deepStrictEqual(ws.index().get("a").synced, [b.id]) && assert.deepStrictEqual(ws.index().get("c").synced, []));
t("syncedRefs lists the pages using a block", () => assert.deepStrictEqual(ws.syncedRefs(b.id).sort(), ["a", "b"]));
t("syncedList carries refs and a text preview", () => { const l = ws.syncedList(); assert.strictEqual(l.length, 1); assert.deepStrictEqual(l[0].refs.sort(), ["a", "b"]); assert.ok(l[0].text.includes("Mara")); });
t("search text of a page includes the synced content", () => assert.ok(ws.textOf("a", docText).includes("harbour office")));
t("editing the block updates the search text of every page showing it", () => { ws.saveSynced(b.id, { doc: { type: "doc", content: [P("Kessel contact: Jonas, orbital dock")] } }); assert.ok(ws.textOf("b", docText).includes("orbital dock")); assert.ok(!ws.textOf("a", docText).includes("harbour")); });
t("every save keeps a snapshot of the previous version", () => { ws.saveSynced(b.id, { doc: { type: "doc", content: [P("third")] } }); const d = path.join(dir, "backups", "synced-" + b.id); assert.ok(fs.existsSync(d) && fs.readdirSync(d).length >= 1); });
t("delete is refused while pages use the block", () => { const r = ws.deleteSynced(b.id); assert.strictEqual(r.ok, false); assert.strictEqual(r.error, "in use"); assert.ok(ws.getSynced(b.id)); });
t("removing the references keeps the content (orphan), nothing is lost", () => { page("a", [P("one")]); page("b", [P("two")]); assert.deepStrictEqual(ws.syncedRefs(b.id), []); assert.ok(ws.getSynced(b.id)); assert.strictEqual(ws.syncedList()[0].refs.length, 0); });
t("a page in the trash still protects the block", () => { page("d", [{ type: "sharedBlock", attrs: { id: b.id } }]); ws.trashPage("d"); assert.deepStrictEqual(ws.syncedRefs(b.id), []); const r = ws.deleteSynced(b.id); assert.strictEqual(r.ok, false); assert.deepStrictEqual(r.trashed, ["d"]); });
t("after the trashed page is restored the reference is back", () => { ws.restorePage("d"); assert.deepStrictEqual(ws.syncedRefs(b.id), ["d"]); });
t("an unused block can be deleted", () => { page("d", [P("x")]); const r = ws.deleteSynced(b.id); assert.strictEqual(r.ok, true); assert.strictEqual(ws.getSynced(b.id), null); });
t("refsOf finds nested references once", () => assert.deepStrictEqual(refsOf({ type: "doc", content: [{ type: "toggle", content: [{ type: "sharedBlock", attrs: { id: "x" } }, { type: "sharedBlock", attrs: { id: "x" } }, { type: "sharedBlock", attrs: { id: "y" } }] }] }), ["x", "y"]));
t("expandSynced inlines content, drops missing blocks and survives cycles", () => {
  const store = { x: { doc: { type: "doc", content: [P("X"), { type: "sharedBlock", attrs: { id: "y" } }] } }, y: { doc: { type: "doc", content: [P("Y"), { type: "sharedBlock", attrs: { id: "x" } }] } } };
  const out = expandSynced({ type: "doc", content: [{ type: "sharedBlock", attrs: { id: "x" } }, { type: "sharedBlock", attrs: { id: "gone" } }, P("end")] }, (id) => store[id]);
  assert.strictEqual(docText(out).replace(/\n+/g, "|"), "X|Y|end|");
});
// ---- version history, restore, unsync everywhere
const h = ws.createSynced({ doc: { type: "doc", content: [P("v1 text")] }, name: "Hist" });
page("h1", [P("p1"), { type: "sharedBlock", attrs: { id: h.id } }]); page("h2", [{ type: "sharedBlock", attrs: { id: h.id } }, P("p2")]);
ws.saveSynced(h.id, { doc: { type: "doc", content: [P("v2 text")] } });
t("history lists the state before a save", () => { const v = ws.syncedVersions(h.id); assert.ok(v.length >= 1); assert.ok(v[0].text.includes("v1 text")); });
t("restore brings the old content back and keeps the current one as a version", () => {
  const v1 = ws.syncedVersions(h.id)[0]; ws.restoreSynced(h.id, v1.t);
  assert.ok(docText(ws.getSynced(h.id).doc).includes("v1 text")); assert.strictEqual(ws.getSynced(h.id).name, "Hist");
  assert.ok(ws.syncedVersions(h.id).some((x) => x.text.includes("v2 text")), "v2 must be restorable again");
  assert.ok(ws.textOf("h2", docText).includes("v1 text"));
});
t("restore of an unknown version does nothing", () => assert.strictEqual(ws.restoreSynced(h.id, "123"), null));
t("unsyncAll gives every page its own copy and leaves the block unused", () => {
  const r = ws.unsyncAll(h.id); assert.deepStrictEqual(r, { pages: 2, nodes: 2 });
  for (const id of ["h1", "h2"]) { const d = ws.getPage(id).doc; assert.ok(!JSON.stringify(d).includes("sharedBlock")); assert.ok(docText(d).includes("v1 text")); }
  assert.deepStrictEqual(ws.syncedRefs(h.id), []); assert.ok(ws.getSynced(h.id));
});
t("unsyncAll also converts pages in the trash", () => { const k = ws.createSynced({ doc: { type: "doc", content: [P("kept")] } }); page("t1", [{ type: "sharedBlock", attrs: { id: k.id } }]); ws.trashPage("t1"); ws.unsyncAll(k.id); ws.restorePage("t1"); assert.ok(!JSON.stringify(ws.getPage("t1").doc).includes("sharedBlock")); assert.ok(docText(ws.getPage("t1").doc).includes("kept")); });
fs.rmSync(dir, { recursive: true, force: true }); console.log(`${n} passed`);
