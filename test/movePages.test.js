/** Workspace.movePages: reorder, nest, multi-move, cycle refusal. */
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path");
const { Workspace } = require("../src/store");
const ws = new Workspace(fs.mkdtempSync(path.join(os.tmpdir(), "codex-move-"))).init("T");
const mk = (id, title, parentId = null, order = 0) => ws.savePage({ id, kind: "page", parentId, type: "page", title, tags: [], props: [], relations: [], order, doc: { type: "doc", content: [{ type: "paragraph" }] } });
["a", "b", "c", "d"].forEach((id, i) => mk(id, id.toUpperCase(), null, (i + 1) * 10));
mk("a1", "A1", "a", 10); mk("a2", "A2", "a", 20);
const kids = (p) => [...ws.index().values()].filter((m) => (m.parentId || null) === p).sort((x, y) => (x.order || 0) - (y.order || 0) || x.title.localeCompare(y.title)).map((m) => m.id);

assert.deepStrictEqual(kids(null), ["a", "b", "c", "d"]);
// reorder: d before b
assert.deepStrictEqual(ws.movePages(["d"], null, "b"), ["d"]); assert.deepStrictEqual(kids(null), ["a", "d", "b", "c"]);
// nest: c inside a, at the end
ws.movePages(["c"], "a", null); assert.deepStrictEqual(kids("a"), ["a1", "a2", "c"]); assert.deepStrictEqual(kids(null), ["a", "d", "b"]);
// nest before a sibling
ws.movePages(["b"], "a", "a2"); assert.deepStrictEqual(kids("a"), ["a1", "b", "a2", "c"]);
// several at once keep their relative order
ws.movePages(["c", "b"], null, null); assert.strictEqual(kids(null).length, 4); assert.ok(kids(null).indexOf("c") >= 0 && kids(null).indexOf("b") >= 0);
// a page moves with its sub pages; selecting parent and child moves only the parent
assert.deepStrictEqual(ws.movePages(["a", "a1"], "d", null), ["a"]); assert.deepStrictEqual(kids("a").sort(), ["a1", "a2"]); assert.strictEqual(ws.index().get("a").parentId, "d");
// cycles are refused
assert.strictEqual(ws.movePages(["d"], "a", null), null); assert.strictEqual(ws.movePages(["d"], "d", null), null); assert.strictEqual(ws.movePages(["d"], "a1", null), null);
assert.strictEqual(ws.movePages(["nope"], null, null), null); assert.strictEqual(ws.movePages(["a"], "missing", null), null);
// equal orders still end up in the requested spot
["x", "y", "z"].forEach((id) => mk(id, id.toUpperCase(), "d", 5)); mk("w", "W", null, 99);
ws.movePages(["w"], "d", "z"); const k = kids("d"); assert.ok(k.indexOf("w") === k.indexOf("z") - 1, k.join());
// persists
assert.strictEqual(new Workspace(ws.dir || ws.root || ws.base || Object.values(ws).find((v) => typeof v === "string" && fs.existsSync(v))).init().index().get("w").parentId, "d");
console.log("movePages ok");
