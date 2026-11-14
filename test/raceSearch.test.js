/** The Race field (a Folk / Monster page) and the properties (Age …) are part of a page's search text; the Kurator export carries the Race field. */
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path");
const { Workspace } = require("../src/store"); const { docText } = require("../src/docText"); const X = require("../src/export");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-race-")); const ws = new Workspace(dir).init("Race");
const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] }); const pg = (o) => ws.savePage({ kind: "page", parentId: null, tags: [], props: [], relations: [], doc: { type: "doc", content: [P("x")] }, ...o });
pg({ id: "warborn", type: "folk", title: "Stormborn" }); pg({ id: "gob", type: "monster", title: "Goblin" });
pg({ id: "vladi", type: "npc", title: "Vladi", relations: [{ name: "Race", id: "warborn", title: "Stormborn" }], props: [{ name: "Age", type: "text", value: "130" }] });
pg({ id: "grub", type: "npc", title: "Grub", relations: [{ name: "Race", id: "gob", title: "Goblin" }] });
const has = (id, q) => ws.textOf(id, docText).includes(q);
assert.ok(has("vladi", "stormborn") && has("vladi", "age: 130") && !has("grub", "stormborn") && has("grub", "goblin"), "race and age are searchable");
const rn = ws.getPage("warborn"); rn.title = "Stormborn Clan"; ws.savePage(rn); assert.ok(has("vladi", "stormborn clan"), "a renamed race is found by its new name");
// export: the Race field travels, a monster race too
const src = { name: "t", appVersion: "x", listPages: () => ws.listPages(), getPage: (id) => ws.getPage(id), settings: () => ws.settings(), timelineData: () => ws.timelineData(), getSynced: () => null, dcChecks: () => [] };
pg({ id: "town", type: "city", title: "Town" }); for (const id of ["vladi", "grub"]) { const p = ws.getPage(id); p.relations.push({ name: "Location", id: "town", title: "Town" }); ws.savePage(p); }
const pkg = X.buildPackage(src, "town", {}); const E = (id) => pkg.entities.find((e) => e.id === id);
assert.strictEqual(E("vladi").profile.race, "Stormborn Clan"); assert.strictEqual(E("vladi").profile.age, "130"); assert.strictEqual(E("grub").profile.race, "Goblin");
fs.rmSync(dir, { recursive: true, force: true }); console.log("race search ok");
