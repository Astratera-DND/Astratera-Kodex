/** Formula engine: operators, implicit multiplication, functions, clauses, errors, autocomplete, presets. */
const assert = require("assert"); const F = require("../src/formula");
let n = 0; const ok = (name, fn) => { fn(); n++; };
const ev = (src, v) => F.evaluate(src, v);
const val = (src, v) => { const r = ev(src, v); assert.ok(r.ok, src + " -> " + r.error); return r.value; };
ok("arithmetic + precedence", () => { assert.strictEqual(val("1 + 2 * 3"), 7); assert.strictEqual(val("(1 + 2) * 3"), 9); assert.strictEqual(val("10 - 4 - 3"), 3); assert.strictEqual(val("2 ^ 3 ^ 2"), 512); assert.strictEqual(val("-2 ^ 2"), -4); assert.strictEqual(val("2 ^ -1"), 0.5); assert.strictEqual(val("7 % 4"), 3); assert.strictEqual(val("8 ÷ 2 × 3"), 12); assert.strictEqual(val("0.5 + .25"), 0.75); });
ok("the first example: 8 + RF + Etappenzahl -4", () => { assert.strictEqual(val("8 + RF + Etappenzahl -4", { RF: 2, Etappenzahl: 5 }), 11); assert.strictEqual(val("8 + rf + etappenzahl -4", { RF: 2, Etappenzahl: 5 }), 11, "case does not matter"); });
ok("implicit multiplication", () => { assert.strictEqual(val("3 (Etappen - 4)", { Etappen: 6 }), 6); assert.strictEqual(val("2 RF", { RF: 4 }), 8); assert.strictEqual(val("(2 + 1)(3 + 1)"), 12); assert.strictEqual(val("max(3 (Etappen - 4))", { Etappen: 6 }), 6, "the second example, read literally"); });
ok("functions", () => { assert.strictEqual(val("max(3; 9; 4)"), 9); assert.strictEqual(val("max(3, 9)"), 9); assert.strictEqual(val("min(3; 9)"), 3); assert.strictEqual(val("clamp(12; 1; 5)"), 5); assert.strictEqual(val("clamp(-3; 1; 5)"), 1); assert.strictEqual(val("round(2.5)"), 3); assert.strictEqual(val("round(2.345; 2)"), 2.35); assert.strictEqual(val("floor(2.9)"), 2); assert.strictEqual(val("ceil(2.1)"), 3); assert.strictEqual(val("abs(-4)"), 4); assert.strictEqual(val("sqrt(16)"), 4); assert.strictEqual(val("pow(2; 10)"), 1024); assert.strictEqual(val("avg(2; 4; 9)"), 5); assert.strictEqual(val("sum(2; 4; 9)"), 15); assert.strictEqual(val("log(1000)"), 3); assert.strictEqual(val("runden(2.6)"), 3, "German names"); assert.strictEqual(val("MAX(1; 2)"), 2); });
ok("if + comparison", () => { assert.strictEqual(val("if(Etappen > 3; 2; 1)", { Etappen: 5 }), 2); assert.strictEqual(val("if(Etappen > 3; 2; 1)", { Etappen: 3 }), 1); assert.strictEqual(val("if(a = 2; 10; 20)", { a: 2 }), 10); assert.strictEqual(val("if(a <= 2; 10; 20)", { a: 2 }), 10); });
ok("clauses: the third example, DriftDays ÷ 3, maximal 5", () => { assert.strictEqual(val("DriftDays ÷ 3 , maximal 5", { DriftDays: 30 }), 5); assert.strictEqual(val("DriftDays ÷ 3 , maximal 5", { DriftDays: 9 }), 3); assert.strictEqual(val("DriftDays ÷ 3, minimal 2", { DriftDays: 3 }), 2); assert.strictEqual(val("DriftDays ÷ 3 maximal 5", { DriftDays: 30 }), 5, "without a comma"); assert.strictEqual(val("10 / 4, gerundet"), 3); assert.strictEqual(val("10 / 4, abgerundet"), 2); assert.strictEqual(val("10 / 4, aufgerundet"), 3); assert.strictEqual(val("a * 2, min 3, max 10", { a: 1 }), 3); assert.strictEqual(val("a * 2, minimal 3, maximal 10", { a: 50 }), 10); assert.ok(!ev("a, max(1; 2)", { a: 5 }).ok, "max( … ) after a comma is a function, not a clause – and a stray one is an error"); });
ok("a clause word is not mistaken for a variable", () => { assert.strictEqual(val("x maximal 4", { x: 9 }), 4); });
ok("unicode and unusual spacing", () => { assert.strictEqual(val("2×3−1"), 5); assert.strictEqual(val("  4   /2 "), 2); assert.strictEqual(val("Größe + 1", { Größe: 4 }), 5); });
ok("errors say what is wrong", () => {
  assert.ok(!ev("").ok && /Write a formula/.test(ev("").error)); assert.ok(/ends too early/.test(ev("1 +").error)); assert.ok(/closing \)/.test(ev("(1 + 2").error)); assert.ok(/too many/.test(ev("1 + 2)").error)); assert.ok(/Division by 0/.test(ev("1 / 0").error));
  assert.ok(/takes 3/.test(ev("clamp(1; 2)").error)); assert.ok(/is a function/.test(ev("max + 1").error)); assert.ok(/Unexpected/.test(ev("1 $ 2").error)); assert.ok(/no result/.test(ev("sqrt(-1)").error));
  assert.ok(/Unexpected separator/.test(ev("1,5 + 2").error), ev("1,5 + 2").error);
});
ok("compile: unknown names are reported, not guessed", () => { const c = F.compile("RF + Etappen * 2", { vars: ["RF"] }); assert.ok(c.ok); assert.deepStrictEqual(c.unknown.map((u) => u.label), ["Etappen"]); assert.ok(!c.run({ RF: 1 }).ok); const d = F.compile("RF + Etappen * 2", { vars: ["rf", "ETAPPEN"] }); assert.strictEqual(d.run({ RF: 1, Etappen: 2 }).value, 5); assert.deepStrictEqual(F.compile("a + b + A", { vars: [] }).names.map((x) => x.label), ["a", "b"]); });
ok("input numbers: comma decimals, blanks", () => { assert.strictEqual(F.parseNum("2,5"), 2.5); assert.strictEqual(F.parseNum(" 7 "), 7); assert.strictEqual(F.parseNum(""), null); assert.strictEqual(F.parseNum("abc"), null); assert.strictEqual(F.parseNum(4), 4); assert.strictEqual(F.parseNum("-"), null); });
ok("number format", () => { assert.strictEqual(F.formatNumber(12, "en"), "12"); assert.strictEqual(F.formatNumber(12.345, "en"), "12.35"); assert.strictEqual(F.formatNumber(12.5, "de"), "12,5"); assert.strictEqual(F.formatNumber(1234.5, "en"), "1234.5"); assert.strictEqual(F.formatNumber(NaN), "–"); });
ok("variable names", () => { assert.strictEqual(F.badVarName("RF"), ""); assert.strictEqual(F.badVarName("Drift_Days2"), ""); assert.ok(F.badVarName("")); assert.ok(F.badVarName("a b")); assert.ok(F.badVarName("2x")); assert.ok(F.badVarName("max")); assert.ok(F.badVarName("maximal")); });
ok("autocomplete", () => {
  let r = F.suggest("8 + ma", 6, ["Etappen"]); assert.deepStrictEqual(r.items.map((i) => i.label), ["max( )"]); assert.strictEqual(r.from, 4); assert.strictEqual(r.to, 6); assert.strictEqual(r.items[0].insert, "max(");
  r = F.suggest("Et", 2, ["Etappen", "RF"]); assert.deepStrictEqual(r.items.map((i) => i.label), ["Etappen"]); assert.strictEqual(r.items[0].kind, "var");
  r = F.suggest("mi", 2, ["Minute"]); assert.strictEqual(r.items[0].label, "Minute", "variables first"); assert.ok(r.items.some((i) => i.label === "min( )"));
  r = F.suggest("x, ma", 5, []); assert.ok(r.items.some((i) => i.label === "maximal"), JSON.stringify(r.items));
  r = F.suggest("x ÷ 3 ma", 8, []); assert.ok(r.items.some((i) => i.insert.startsWith(", maximal")), JSON.stringify(r.items));
  r = F.suggest("8 + ", 4, ["RF"]); assert.strictEqual(r.items.length, 0); r = F.suggest("8 + ", 4, ["RF"], { ctrl: true }); assert.ok(r.items.length > 1 && r.items[0].label === "RF");
  r = F.suggest("3", 1, ["RF"]); assert.strictEqual(r.items.length, 0, "no suggestions inside a number");
  r = F.suggest("clamp(Et", 8, ["Etappen"]); assert.strictEqual(r.items[0].label, "Etappen"); assert.strictEqual(r.from, 6);
});
ok("presets", () => {
  const p = F.normalizePreset({ id: "f1", name: "  Rest ", expr: "8 + RF + Etappen - 4", vars: [{ name: "RF", def: "2,5" }, { name: "RF" }, { name: "bad name" }, { name: "max" }, { name: "Etappen", def: 3 }] });
  assert.deepStrictEqual(p.vars, [{ name: "RF", def: 2.5 }, { name: "Etappen", def: 3 }]); assert.strictEqual(p.name, "Rest");
  assert.strictEqual(F.runPreset(p, {}).value, 8 + 2.5 + 3 - 4, "defaults"); assert.strictEqual(F.runPreset(p, { RF: 1, Etappen: "10" }).value, 15); assert.strictEqual(F.runPreset(p, { rf: 0 }).value, 7);
  assert.ok(!F.runPreset({ ...p, expr: "RF + Zeit" }, {}).ok); assert.strictEqual(F.normalizePreset(null).name, "Formula");
});
console.log(n + " formula checks passed");
{
  const p = F.normalizePreset({ id: "f2", name: "Travel", expr: "ignored", vars: [{ name: "Days", def: 10 }], select: { label: "Terrain", options: [{ id: "road", name: "Road", expr: "Days ÷ 3" }, { name: "Swamp", expr: "Days ÷ 1.5, maximal 4" }, { id: "road", name: "", expr: "Days" }] } });
  assert.deepStrictEqual(p.select.options.map((o) => o.id), ["road", "o2", "o3"], "ids are kept, doubles and missing ones get new ones");
  assert.strictEqual(p.select.options[2].name, "Option 3"); assert.strictEqual(p.select.label, "Terrain");
  assert.strictEqual(F.runPreset(p, {}, "road").value, 10 / 3); assert.strictEqual(F.runPreset(p, {}, "o2").value, 4); assert.strictEqual(F.runPreset(p, { Days: 3 }, "o2").value, 2);
  assert.strictEqual(F.runPreset(p, {}, "gone").value, 10 / 3, "an unknown choice falls back to the first"); assert.strictEqual(F.runPreset(p, {}).value, 10 / 3);
  assert.strictEqual(F.activeOption(p, "o2").name, "Swamp"); assert.strictEqual(F.exprOf(p, "o2"), "Days ÷ 1.5, maximal 4"); assert.strictEqual(F.activeOption({ name: "x", expr: "1" }, ""), null); assert.strictEqual(F.exprOf({ name: "x", expr: "1+1" }, ""), "1+1");
  assert.deepStrictEqual(F.allExprs(p).map((x) => x.name), ["Road", "Swamp", "Option 3"]); assert.strictEqual(F.allExprs({ name: "x", expr: "1" }).length, 1);
  assert.strictEqual(F.normalizePreset({ name: "a", select: { options: [] } }).select, null, "no options = no dropdown");
  assert.ok(!F.runPreset({ ...p, select: { options: [{ id: "a", name: "Bad", expr: "Days +" }] } }, {}, "a").ok);
  console.log("selector checks passed");
}
