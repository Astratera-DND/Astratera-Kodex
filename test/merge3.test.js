const assert = require("assert"); const { merge3, deepEq } = require("../src/merge3");
const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
const page = (o) => ({ id: "p", title: "T", icon: "📄", tags: [], props: [], doc: { type: "doc", content: [P("one"), P("two"), P("three")] }, updatedAt: "2026-01-01", ...o });
const txt = (pg) => pg.doc.content.map((b) => b.content[0].text).join("|");
// only one side changed
let r = merge3(page(), page({ title: "Local" }), page()); assert.strictEqual(r.value.title, "Local"); assert.deepStrictEqual(r.conflicts, []);
r = merge3(page(), page(), page({ icon: "🏰" })); assert.strictEqual(r.value.icon, "🏰");
// different fields on both sides
r = merge3(page(), page({ title: "Local" }), page({ icon: "🏰" })); assert.strictEqual(r.value.title, "Local"); assert.strictEqual(r.value.icon, "🏰"); assert.deepStrictEqual(r.conflicts, []);
// same field differently → prefer a, reported
r = merge3(page(), page({ title: "A" }), page({ title: "B" })); assert.strictEqual(r.value.title, "A"); assert.deepStrictEqual(r.conflicts, ["title"]);
r = merge3(page(), page({ title: "A" }), page({ title: "B" }), { prefer: "b" }); assert.strictEqual(r.value.title, "B");
// blocks: edits in different places, an insertion and a deletion
const A = page({ doc: { type: "doc", content: [P("ONE"), P("two"), P("three")] } });
const B = page({ doc: { type: "doc", content: [P("one"), P("two"), P("three"), P("four")] } });
r = merge3(page(), A, B); assert.strictEqual(txt(r.value), "ONE|two|three|four"); assert.deepStrictEqual(r.conflicts, []);
const C = page({ doc: { type: "doc", content: [P("one"), P("three")] } });
r = merge3(page(), A, C); assert.strictEqual(txt(r.value), "ONE|three"); assert.deepStrictEqual(r.conflicts, []);
// both append at the end: both kept
r = merge3(page(), page({ doc: { type: "doc", content: [P("one"), P("two"), P("three"), P("x")] } }), page({ doc: { type: "doc", content: [P("one"), P("two"), P("three"), P("y")] } })); assert.strictEqual(txt(r.value), "one|two|three|x|y"); assert.deepStrictEqual(r.conflicts, []);
// same block changed differently
r = merge3(page(), page({ doc: { type: "doc", content: [P("one"), P("TWO-a"), P("three")] } }), page({ doc: { type: "doc", content: [P("one"), P("TWO-b"), P("three")] } })); assert.strictEqual(txt(r.value), "one|TWO-a|three"); assert.strictEqual(r.conflicts.length, 1);
r = merge3(page(), page({ doc: { type: "doc", content: [P("one"), P("TWO-a"), P("three")] } }), page({ doc: { type: "doc", content: [P("one"), P("TWO-b"), P("three")] } }), { prefer: "b" }); assert.strictEqual(txt(r.value), "one|TWO-b|three");
// updatedAt: the later one
r = merge3(page(), page({ updatedAt: "2026-02-01", title: "A" }), page({ updatedAt: "2026-03-01", icon: "x" })); assert.strictEqual(r.value.updatedAt, "2026-03-01");
// arrays with ids (ideas, props…)
const I = (id, text, extra = {}) => ({ id, text, ...extra });
const bs = { ideas: [I("1", "a"), I("2", "b")] };
r = merge3(bs, { ideas: [I("1", "a!"), I("2", "b")] }, { ideas: [I("1", "a"), I("2", "b"), I("3", "c")] }); assert.deepStrictEqual(r.value.ideas.map((i) => i.id + i.text), ["1a!", "2b", "3c"]); assert.deepStrictEqual(r.conflicts, []);
r = merge3(bs, { ideas: [I("2", "b")] }, { ideas: [I("1", "a"), I("2", "b")] }); assert.deepStrictEqual(r.value.ideas.map((i) => i.id), ["2"]);
r = merge3(bs, { ideas: [I("2", "b")] }, { ideas: [I("1", "changed"), I("2", "b")] }); assert.deepStrictEqual(r.value.ideas.map((i) => i.id), ["1", "2"]); // deleted on one side, changed on the other: the change survives
// key deleted on one side
r = merge3({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 2, c: 3 }); assert.deepStrictEqual(r.value, { a: 1, c: 3 });
// big pages stay fast
const big = { content: Array.from({ length: 600 }, (_, i) => P("line " + i)) }; const bigA = { content: big.content.map((b, i) => (i === 10 ? P("A") : b)) }; const bigB = { content: big.content.map((b, i) => (i === 500 ? P("B") : b)) };
const t0 = Date.now(); r = merge3(big, bigA, bigB); assert.ok(Date.now() - t0 < 2000); assert.strictEqual(r.value.content[10].content[0].text, "A"); assert.strictEqual(r.value.content[500].content[0].text, "B");
assert.ok(deepEq({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
console.log("merge3 ok");
