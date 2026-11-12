/** Unit tests (no browser): chained "present here", and the index rebuild after a version bump. */
const assert = require("assert"); const fs = require("fs"); const os = require("os"); const path = require("path");
const { presentHere, descendants } = require("../src/places");
const { Workspace } = require("../src/store"); const openWorkspace = (dir) => new Workspace(dir).init();
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const M = [
  { id: "u", title: "Universe", type: "universe" }, { id: "s", title: "System", type: "system", placeParent: "u" }, { id: "p", title: "Planet", type: "planet", placeParent: "s" },
  { id: "c", title: "City", type: "city", placeParent: "p" }, { id: "v", title: "Bar", type: "venue", placeParent: "c" }, { id: "x", title: "Other", type: "planet", placeParent: "s" },
  { id: "n1", title: "Barkeep", type: "npc", places: ["v"] }, { id: "n2", title: "Mayor", type: "npc", places: ["c"] }, { id: "f1", title: "Guild", type: "faction", places: ["c", "v"] }, { id: "n3", title: "Hermit", type: "npc", places: ["x"] }, { id: "i1", title: "Lost", type: "item" },
];
t("descendants are found nearest first", () => assert.deepStrictEqual(descendants(M, "s").map((m) => m.id), ["p", "x", "c", "v"]));
t("deep present-here chains through sub-places", () => assert.deepStrictEqual(presentHere(M, "p").map((r) => r.page.id).sort(), ["f1", "n1", "n2"]));
t("via names the place the page is located in", () => { const r = presentHere(M, "p"); assert.strictEqual(r.find((x) => x.page.id === "n1").via.id, "v"); assert.strictEqual(r.find((x) => x.page.id === "f1").via.id, "c"); });
t("a page in several places appears once, with the others in 'also'", () => { const f = presentHere(M, "p").filter((x) => x.page.id === "f1"); assert.strictEqual(f.length, 1); assert.deepStrictEqual(f[0].also.map((x) => x.id), ["v"]); });
t("direct only", () => assert.deepStrictEqual(presentHere(M, "c", { deep: false }).map((r) => r.page.id).sort(), ["f1", "n2"]));
t("places themselves are not residents", () => assert.ok(!presentHere(M, "s").some((r) => r.page.type === "planet")));
t("cycles do not hang", () => { const C = [{ id: "a", type: "region", placeParent: "b" }, { id: "b", type: "region", placeParent: "a" }]; assert.strictEqual(descendants(C, "a").length, 1); });
t("an index written by an older version is rebuilt (properties appear)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-idx-")); const ws = openWorkspace(dir);
  ws.savePage({ id: "a1", title: "Aether", kind: "row", type: "folk", tags: [], props: [{ name: "Lebensdauer", type: "text", value: "300 - 500" }], relations: [], doc: { type: "doc", content: [] } }); ws.flushIndex();
  const idx = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")); for (const m of idx) delete m.props; fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify(idx)); fs.unlinkSync(path.join(dir, "index.version"));
  const again = openWorkspace(dir); assert.deepStrictEqual(again.listPages()[0].props.map((x) => x.n), ["Lebensdauer"]); fs.rmSync(dir, { recursive: true, force: true });
});
console.log(n + " passed");
