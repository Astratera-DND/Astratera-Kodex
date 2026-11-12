const assert = require("assert"); const X = require("../src/xlink");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const P = (x, attrs) => ({ type: "paragraph", ...(attrs ? { attrs } : {}), content: x ? [{ type: "text", text: x }] : [] });
const LI = (x) => ({ type: "listItem", content: [P(x)] });
const sec = (role, ...b) => ({ type: "toggle", attrs: { role }, content: [P("T"), ...b] });

t("groups collect marked blocks per key in page order, without the mark", () => {
  const doc = { type: "doc", content: [sec("history", P("980-900 Jahre - Druck", { xlink: "tl:a1" }), { type: "bulletList", attrs: { xlink: "tl:a1" }, content: [LI("x"), LI("y")] }, P("free"), P("other", { xlink: "lore:b2" })), P("bad", { xlink: "nonsense" })] };
  const g = X.groups(doc); assert.deepStrictEqual(g.map((x) => [x.key, x.blocks.length]), [["tl:a1", 2], ["lore:b2", 1]]);
  assert.ok(!JSON.stringify(g).includes("xlink")); assert.strictEqual(g[0].kind, "tl"); assert.strictEqual(g[0].id, "a1");
});
t("strip removes a key (or all)", () => {
  const doc = { type: "doc", content: [sec("x", P("a", { xlink: "tl:1" }), P("b", { xlink: "lore:2" }))] };
  assert.strictEqual(X.strip(doc, (k) => k === "tl:1"), 1); assert.deepStrictEqual(X.groups(doc).map((x) => x.key), ["lore:2"]); assert.strictEqual(X.strip(doc), 1); assert.deepStrictEqual(X.groups(doc), []);
});
t("hash is stable and changes with the text", () => {
  assert.strictEqual(X.hash([P("a")]), X.hash([{ content: [{ text: "a", type: "text" }], type: "paragraph" }])); assert.notStrictEqual(X.hash([P("a")]), X.hash([P("b")]));
});
t("a time line + bullets become one event: range, title, body kept", () => {
  const blocks = [P("980-900 Jahre - Druck"), { type: "bulletList", content: [LI("Zogen sich zurück"), LI("Erklären sich für unabhängig")] }, P("Das Universum hört nicht zu"), { type: "image", attrs: { src: "assets/x.png" } }];
  const e = X.timeEvent(blocks); assert.deepStrictEqual([e.at, e.to, e.title, e.timed], [-980, -900, "Druck", true]); assert.strictEqual(e.body.length, 3); assert.strictEqual(e.body[0].type, "bulletList"); assert.strictEqual(e.body[2].type, "image");
});
t("a long first line keeps its text in the body; an empty title falls back to the body", () => {
  const long = "vor 300 Jahren: " + "Der Riss öffnet sich über der Hauptstadt und nichts ist mehr wie früher, die Menschen fliehen in die Berge und warten.";
  const e = X.timeEvent([P(long)]); assert.strictEqual(e.at, -300); assert.ok(e.title.endsWith("…") && e.title.length < 80); assert.ok(/Hauptstadt/.test(JSON.stringify(e.body)));
  const f = X.timeEvent([P("200 Jahre"), P("Der Krieg endet.")]); assert.strictEqual(f.title, "Der Krieg endet"); assert.strictEqual(f.body.length, 1);
});
t("a group that does not start with a time is not timed", () => {
  const e = X.timeEvent([P("Ein Absatz ohne Zeit")]); assert.strictEqual(e.timed, false); assert.strictEqual(e.at, null);
});
t("lore doc", () => { const l = X.loreDoc([P("a"), { type: "bulletList", content: [LI("b")] }]); assert.strictEqual(l.doc.content.length, 2); assert.ok(/a/.test(l.text) && /b/.test(l.text)); });
t("a toggle whose title is the time line: its title carries the time, what is folded inside is the text", () => {
  const tg = (title, ...b) => ({ type: "toggle", attrs: { open: true }, content: [P(title), ...b] });
  const blocks = [tg("980-900 Jahre - Druck", { type: "bulletList", content: [LI("Zogen sich zurück"), LI("Kompletter Außenkontakt verloren")] }, { type: "blockquote", content: [P("Das Universum hört nicht zu")] })];
  assert.ok(X.timeLine(blocks[0]), "the toggle starts an entry");
  const e = X.timeEvent(blocks); assert.strictEqual(e.timed, true); assert.strictEqual(e.at, -980); assert.strictEqual(e.to, -900); assert.strictEqual(e.title, "Druck");
  assert.deepStrictEqual(e.body.map((b) => b.type), ["bulletList", "blockquote"], "the title line is not repeated, the folded blocks are the body");
  assert.ok(!X.timeLine(tg("Ein Absatz ohne Zeit", P("vor 300 Jahren ..."))), "a toggle without a time in its title is no entry");
});
t("folding / opening a toggle does not change the hash", () => {
  const mk = (open) => ({ type: "toggle", attrs: { open }, content: [P("980-900 Jahre - Druck"), P("x")] });
  assert.strictEqual(X.hash([mk(true)]), X.hash([mk(false)])); assert.notStrictEqual(X.hash([mk(true)]), X.hash([{ ...mk(true), content: [P("980-900 Jahre - Druck"), P("y")] }]));
});
console.log(n + " xlink checks passed");
