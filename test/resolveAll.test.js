const assert = require("assert");
const RA = require("../src/resolveAll"); const QT = require("../src/quotes");
const P = (t) => ({ type: "paragraph", content: t ? [{ type: "text", text: t }] : undefined });
const txt = (b) => JSON.stringify(b);
const findRace = (v) => (/^stormborn$/i.test(v) ? { id: "w1", title: "Stormborn" } : null);

// the test text of the DM
const blocks = [P("Test text Vladi,"), { type: "blockquote", content: [P("Saying")] }, P("Alter: 130 Jahre,"), P("Rasse:  Stormborn"), P("Historie: "), { type: "bulletList", content: [{ type: "listItem", content: [P("Test")] }] }];
const r = RA.structure(blocks, { isNpc: true, findRace });
assert.strictEqual(r.age, "130"); assert.deepStrictEqual(r.race, { id: "w1", title: "Stormborn" });
assert.deepStrictEqual(r.blocks.map((b) => b.type), ["paragraph", "blockquote", "toggle"]);
const t = r.blocks[2]; assert.strictEqual(t.attrs.role, "history"); assert.strictEqual(t.content[0].content[0].text, "Historie"); assert.strictEqual(t.content[1].type, "bulletList");
assert.deepStrictEqual(r.sections, [{ role: "history", title: "Historie" }]);
// not an NPC: the lines stay (Alter becomes the Age section)
const r2 = RA.structure(blocks, { isNpc: false });
assert.strictEqual(r2.age, null); assert.deepStrictEqual(r2.blocks.map((b) => b.type), ["paragraph", "blockquote", "toggle", "toggle"]);
assert.strictEqual(r2.blocks[2].attrs.role, "age"); assert.strictEqual(r2.blocks[2].content.length, 3); // the Rasse line is the body of the Age section until "Historie"
 assert.strictEqual(r2.blocks[2].content[1].content[0].text, "130 Jahre,");
// unknown race stays as text and is reported
const r3 = RA.structure([P("Rasse: Nobody")], { isNpc: true, findRace }); assert.strictEqual(r3.race, null); assert.strictEqual(r3.unknownRace, "Nobody"); assert.strictEqual(r3.blocks.length, 1);
// section runs until the next section line; inline rest is kept
const r4 = RA.structure([P("Geheimnisse: Er lügt."), P("Mehr dazu."), P("Aussehen"), P("Groß."), { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Anderes" }] }, P("x")], {});
assert.deepStrictEqual(r4.blocks.map((b) => b.type), ["toggle", "toggle", "heading", "paragraph"]);
assert.strictEqual(r4.blocks[0].attrs.role, "secrets"); assert.strictEqual(r4.blocks[0].content.length, 3); assert.strictEqual(r4.blocks[0].content[1].content[0].text, "Er lügt.");
assert.strictEqual(r4.blocks[1].attrs.role, "appearance");
// ordinary sentences are not sections
const r5 = RA.structure([P("Die Geschichte der Stadt ist lang."), P("Geschichte der Stadt"), P("Notizen zu heute: nichts")], {}); assert.strictEqual(r5.changed, false); assert.strictEqual(r5.blocks.length, 3);
// explode: one paragraph with soft line breaks
const hb = { type: "paragraph", content: [{ type: "text", text: "Vladi sagt" }, { type: "hardBreak" }, { type: "text", text: "Alter: 40" }, { type: "hardBreak" }, { type: "text", text: "Historie:" }] };
const ex = RA.explode([hb]); assert.strictEqual(ex.changed, true); assert.strictEqual(ex.blocks.length, 3); assert.strictEqual(ex.blocks[1].content[0].text, "Alter: 40");
const plain = { type: "paragraph", content: [{ type: "text", text: "a" }, { type: "hardBreak" }, { type: "text", text: "b" }] }; assert.strictEqual(RA.explode([plain]).changed, false);
// quote blocks are dialog
assert.strictEqual(QT.quoteOf({ type: "blockquote", content: [P("Saying")] }), "Saying"); assert.strictEqual(QT.quoteOf({ type: "blockquote", content: [P("A"), P("B")] }), "A B");
assert.strictEqual(QT.quoteOf({ type: "blockquote", content: [{ type: "bulletList", content: [] }] }), null);
assert.strictEqual(QT.lineNode({ type: "blockquote", content: [P("A"), P("B")] }).content.map((n) => n.text).join(""), "A B");
const ad = QT.addDialog({ type: "doc", content: [P("x")] }, [QT.lineNode({ type: "blockquote", content: [P("Saying")] })]); assert.strictEqual(ad.added, 1); assert.strictEqual(ad.doc.content[1].attrs.role, "dialog");
console.log("resolveAll ok");
