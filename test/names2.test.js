/** NPC names, part 2: suggestions (Markov), list import/export, collect-from-pages plan, store bulk actions. */
const assert = require("assert"); const fs = require("fs"); const os = require("os"); const path = require("path");
const { suggest, rng, wordsOf } = require("../src/nameGen"); const NL = require("../src/nameList"); const { Workspace } = require("../src/store");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.stack); process.exitCode = 1; } };
const ELVES = ["Aelindra", "Thalion", "Silvaris", "Elowen", "Caelith", "Faelar", "Isilmë", "Lirael", "Naerith", "Valandil", "Mirielle", "Galadwen", "Erendil", "Aravel"];

t("rng is deterministic and in [0,1)", () => { const a = rng(7), b = rng(7); const xs = [a(), a(), a()]; assert.deepStrictEqual(xs, [b(), b(), b()]); assert.ok(xs.every((x) => x >= 0 && x < 1)); assert.notStrictEqual(rng(8)(), xs[0]); });
t("suggestions: same seed same result, other seed other result", () => { const a = suggest(ELVES, { seed: 3 }).names, b = suggest(ELVES, { seed: 3 }).names, c = suggest(ELVES, { seed: 4 }).names; assert.deepStrictEqual(a, b); assert.notDeepStrictEqual(a, c); assert.ok(a.length >= 10, "got " + a.length); });
t("suggestions are new, capitalised, unique and plausibly sized", () => {
  const out = suggest(ELVES, { seed: 1, count: 20 }).names; const have = new Set(ELVES.map((x) => x.toLowerCase())); assert.strictEqual(new Set(out.map((x) => x.toLowerCase())).size, out.length);
  for (const x of out) { assert.ok(!have.has(x.toLowerCase()), x + " is not new"); assert.ok(/^\p{Lu}/u.test(x), x); assert.ok(x.length >= 4 && x.length <= 12, x); }
});
t("avoid list and used names are respected; too few names gives reason", () => { const out = suggest(ELVES, { seed: 1, count: 30, avoid: ["Aelindra"] }).names; assert.ok(!out.includes("Aelindra")); assert.deepStrictEqual(suggest(["Ann", "Bo"], {}), { names: [], reason: "few" }); assert.deepStrictEqual(suggest([], {}), { names: [], reason: "few" }); });
t("two-word lists give two-word suggestions", () => { const out = suggest(["Mara Voss", "Joss Kett", "Tess Orlin", "Bran Dacker", "Lena Voss", "Orrin Fell"], { seed: 2, count: 6 }).names; assert.ok(out.length > 0 && out.every((x) => x.split(" ").length === 2), out.join("|")); });
t("words of a name", () => assert.deepStrictEqual(wordsOf("  Mara-Lee O'Neil, "), ["Mara-Lee", "O'Neil"]));

t("parse text: headings, commas, names before the first heading", () => {
  const r = NL.parseNameText("Zed, Yara\n# Elves\nAelindra\nThalion; Elowen\n\n## Dwarves ##\nBrokk"); assert.strictEqual(r.csv, false);
  assert.deepStrictEqual(r.groups.map((g) => [g.folk, g.names.map((x) => x.name)]), [[null, ["Zed", "Yara"]], ["Elves", ["Aelindra", "Thalion", "Elowen"]], ["Dwarves", ["Brokk"]]]);
});
t("parse csv with quotes, notes and used", () => {
  const r = NL.parseNameText('folk,name,note,used\nElves,Aelindra,"smith, gruff",yes\n,Zed,,\nElves,"Q ""the"" Q",,'); assert.strictEqual(r.csv, true);
  assert.deepStrictEqual(r.groups.map((g) => [g.folk, g.names.map((x) => [x.name, x.note, x.used])]), [["Elves", [["Aelindra", "smith, gruff", true], ["Q \"the\" Q", "", false]]], [null, [["Zed", "", false]]]]);
});
t("export text and csv round trip through the parser", () => {
  const folks = { e: "Elves", d: "Dwarves" }; const names = [{ name: "Thalion", folk: "e", used: false }, { name: "Aelindra", folk: "e", used: true, note: "a, b" }, { name: "Brokk", folk: "d", used: false }, { name: "Zed", folk: "", used: false }];
  const txt = NL.formatNameText(names, (id) => folks[id]); assert.strictEqual(txt, "Zed\n\n# Dwarves\nBrokk\n\n# Elves\nAelindra\nThalion\n");
  const back = NL.parseNameText(txt); assert.deepStrictEqual(back.groups.map((g) => g.folk), [null, "Dwarves", "Elves"]);
  const csv = NL.formatNameCsv(names, (id) => folks[id]); const c2 = NL.parseNameText(csv); const flat = c2.groups.flatMap((g) => g.names.map((x) => [g.folk, x.name, x.note, x.used]));
  assert.ok(flat.some((x) => x[1] === "Aelindra" && x[0] === "Elves" && x[2] === "a, b" && x[3] === true)); assert.strictEqual(flat.length, 4);
});
t("collect plan: marks existing, moves unsorted into the folk, adds new, releases names of deleted pages", () => {
  const names = [{ id: "n1", name: "Mara Voss", folk: "f1", used: false }, { id: "n2", name: "Joss", folk: "", used: false }, { id: "n3", name: "Old", folk: "f1", used: true, usedOn: "gone" }, { id: "n4", name: "Tess", folk: "f1", used: true, usedOn: "p9" }, { id: "n5", name: "Rex", folk: "f2", used: false }];
  const pages = [{ id: "p1", title: "Mara Voss", folk: "f1" }, { id: "p2", title: "joss", folk: "f1" }, { id: "p3", title: "Newbie", folk: "f2" }, { id: "p4", title: "Newbie", folk: "f2" }, { id: "p5", title: "Tess", folk: "f1" }, { id: "p6", title: "Rex", folk: "" }, { id: "p7", title: "Untitled", folk: "" }, { id: "p8", title: "Old", folk: "f1" }];
  const plan = NL.planCollect(names, pages, new Set(["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"]));
  assert.deepStrictEqual(plan.release, ["n3"]); assert.deepStrictEqual(plan.add, [{ name: "Newbie", folk: "f2", usedOn: "p3" }]);
  assert.deepStrictEqual(plan.mark.map((m) => [m.id, m.usedOn, m.folk]).sort(), [["n1", "p1", "f1"], ["n2", "p2", "f1"], ["n3", "p8", "f1"], ["n5", "p6", "f2"]]); // Tess is used on another page: left alone
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-names2-")); const ws = new Workspace(dir).init(); const F1 = "11111111-1111-4111-8111-111111111111", F2 = "22222222-2222-4222-8222-222222222222", PG = "33333333-3333-4333-8333-333333333333";
t("store: bulk used / unused / move (merging duplicates) / delete", () => {
  const a = ws.addNames("A1, A2, A3", F1).added.map((x) => x.id); ws.addNames("A2", F2);
  assert.strictEqual(ws.bulkNames(a, "used").n, 3); assert.ok(ws.names().filter((x) => a.includes(x.id)).every((x) => x.used && x.usedOn === null));
  assert.strictEqual(ws.bulkNames([a[0]], "unused").n, 1); assert.strictEqual(ws.names().find((x) => x.id === a[0]).used, false);
  const r = ws.bulkNames(a, "move", F2); assert.strictEqual(r.n, 3); assert.strictEqual(r.merged, 1); assert.strictEqual(ws.names().filter((x) => x.folk === F2 && x.name.toLowerCase() === "a2").length, 1); assert.strictEqual(ws.names().filter((x) => x.folk === F1).length, 0);
  assert.strictEqual(ws.bulkNames(a, "delete").n, 2); assert.strictEqual(ws.bulkNames(["nope"], "delete").n, 0); assert.strictEqual(ws.bulkNames(a, "bogus").n, 0);
});
t("store: applyCollect writes the plan once", () => {
  const x = ws.addNames("Kal", "").added[0]; const gone = ws.addNames("Ghost", F1).added[0]; ws.updateName(gone.id, { used: true, usedOn: "44444444-4444-4444-8444-444444444444" });
  const r = ws.applyCollect({ add: [{ name: "Fresh", folk: F1, usedOn: PG }], mark: [{ id: x.id, usedOn: PG, folk: F2 }], release: [gone.id] }); assert.deepStrictEqual(r, { added: 1, marked: 1, released: 1 });
  const k = ws.names().find((q) => q.id === x.id); assert.ok(k.used && k.usedOn === PG && k.folk === F2); assert.ok(ws.names().find((q) => q.name === "Fresh").used); assert.strictEqual(ws.names().find((q) => q.id === gone.id).used, false);
});
console.log(n + " names2 checks passed");
