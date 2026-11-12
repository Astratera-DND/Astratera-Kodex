const assert = require("assert"); const D = require("../src/docDiff");
const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
const T = (title, ...kids) => ({ type: "toggle", attrs: { role: "history" }, content: [P(title), ...kids] });
const L = (...t) => ({ type: "bulletList", content: t.map((x) => ({ type: "listItem", content: [P(x)] })) });
const a = { title: "Vladi", tags: [{ label: "Elf" }], props: [], doc: { type: "doc", content: [P("Intro"), T("Historie", P("Born in Vael."), L("one", "two")), P("End")] } };
const b = { title: "Vladimir", tags: [{ label: "Elf" }, { label: "Noble" }], props: [], doc: { type: "doc", content: [P("Intro"), T("Historie", P("Born in Vael Drift."), L("one", "two", "three")), P("End")] } };
const d = D.diffPages(a, b);
assert.deepStrictEqual(d.fields.map((f) => f.field).sort(), ["tags", "title"]); assert.strictEqual(d.fields.find((f) => f.field === "title").after, "Vladimir");
assert.strictEqual(d.hunks.length, 2); assert.deepStrictEqual(d.hunks[0].removed, ["Born in Vael."]); assert.deepStrictEqual(d.hunks[0].added, ["Born in Vael Drift."]); assert.strictEqual(d.hunks[0].ctx, "Historie");
assert.deepStrictEqual(d.hunks[1].added, ["• three"]); assert.deepStrictEqual(d.hunks[1].removed, []);
// a new page: everything added
const n = D.diffPages(null, b); assert.ok(n.hunks.length === 1 && n.hunks[0].added.length >= 4 && n.hunks[0].removed.length === 0);
// nothing changed
assert.deepStrictEqual(D.diffPages(a, a), { fields: [], hunks: [], total: 0 });
// lines
assert.deepStrictEqual(D.docLines(a.doc).map((l) => l.text), ["Intro", "▸ Historie (history)", "Born in Vael.", "• one", "• two", "End"]);
assert.strictEqual(D.docLines({ type: "doc", content: [{ type: "statBlock", attrs: { data: { name: "Orc" } } }] })[0].text.startsWith("[Stat block: Orc]"), true);
// json
const j = D.diffJson({ tagColors: { Rome: "red" }, ideas: [{ id: "1", text: "a" }, { id: "2", text: "b" }] }, { tagColors: { Rome: "blue", Paris: "green" }, ideas: [{ id: "1", text: "a!" }, { id: "3", text: "c" }] });
assert.ok(j.some((x) => x.path === "tagColors › Rome" && x.op === "changed" && x.after === "blue") && j.some((x) => x.path === "tagColors › Paris" && x.op === "added") && j.some((x) => x.op === "added" && x.after === "c") && j.some((x) => x.op === "removed" && x.before === "b") && j.some((x) => x.path.includes("ideas") && x.op === "changed" && x.after === "a!"), JSON.stringify(j));
console.log("docDiff ok");
