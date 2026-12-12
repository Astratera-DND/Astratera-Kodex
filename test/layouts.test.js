/** Window layouts: the pure logic (src/layouts.js). */
const assert = require("assert"); const L = require("../src/layouts");
let failed = 0; const t = (name, fn) => { try { fn(); console.log("  ok   " + name); } catch (e) { failed++; console.log("  FAIL " + name + "\n       " + (e && e.stack || e)); } };
const W = (...locs) => ({ bounds: { x: 10, y: 20, width: 900, height: 700, maximized: false }, tabs: locs.map((l) => ({ hist: [l], i: 0 })), active: 0 });

t("cleanTabs keeps a good tab list and its history position", () => {
  const r = L.cleanTabs([{ hist: ["home", "p1", "p2"], i: 1 }, { hist: ["timeline:x"], i: 0 }], 1);
  assert.deepStrictEqual(r, { tabs: [{ hist: ["home", "p1", "p2"], i: 1 }, { hist: ["timeline:x"], i: 0 }], active: 1 });
});
t("cleanTabs drops garbage, repairs positions, clamps the active tab", () => {
  assert.strictEqual(L.cleanTabs("no", 0), null); assert.strictEqual(L.cleanTabs([], 0), null); assert.strictEqual(L.cleanTabs([{ hist: [] }, null, { hist: [3, ""] }], 0), null);
  const r = L.cleanTabs([{ hist: ["a", 7, "b", "", "c"], i: 4 }, { hist: ["z"], i: 9 }], 99); // i points at "c" (valid entries a, b, c → index 2)
  assert.deepStrictEqual(r.tabs, [{ hist: ["a", "b", "c"], i: 2 }, { hist: ["z"], i: 0 }]); assert.strictEqual(r.active, 1);
  assert.strictEqual(L.cleanTabs([{ hist: ["a"], i: 0 }], -4).active, 0);
});
t("cleanTabs limits tabs and history and keeps the current entry", () => {
  const hist = Array.from({ length: 100 }, (_, i) => "p" + i); const r = L.cleanTabs([{ hist, i: 99 }], 0); assert.strictEqual(r.tabs[0].hist.length, L.MAX.hist); assert.strictEqual(r.tabs[0].hist[r.tabs[0].i], "p99");
  const r2 = L.cleanTabs([{ hist, i: 10 }], 0); assert.ok(r2.tabs[0].i >= 0 && r2.tabs[0].i < r2.tabs[0].hist.length);
  assert.strictEqual(L.cleanTabs(Array.from({ length: 80 }, () => ({ hist: ["home"], i: 0 })), 0).tabs.length, L.MAX.tabs);
});
t("save adds, keeps order, and replaces a layout of the same name (any capitals) keeping id and place", () => {
  let r = L.save([], "Writing", [W("a", "b")], 0, 1); assert.strictEqual(r.replaced, false); const id = r.layout.id; assert.ok(id);
  r = L.save(r.list, " playing ", [W("c"), W("d")], 1, 2); assert.deepStrictEqual(r.list.map((l) => l.name), ["Writing", "playing"]); assert.strictEqual(r.layout.focus, 1);
  r = L.save(r.list, "WRITING", [W("z")], 0, 3); assert.strictEqual(r.replaced, true); assert.strictEqual(r.list.length, 2); assert.strictEqual(r.list[0].id, id); assert.strictEqual(r.list[0].windows[0].tabs[0].hist[0], "z"); assert.strictEqual(r.list[0].name, "Writing", "the name stays as it was written");
});
t("save refuses an empty name and nothing to save", () => {
  assert.throws(() => L.save([], "  ", [W("a")]), /name/); assert.throws(() => L.save([], "x", []), /no window/); assert.throws(() => L.save([], "x", [{ bounds: null, tabs: [], active: 0 }]), /no window/);
});
t("rename / remove", () => {
  let r = L.save([], "A", [W("a")]); r = L.save(r.list, "B", [W("b")]); const [a, b] = r.list;
  assert.throws(() => L.rename(r.list, a.id, "b"), /already/); assert.throws(() => L.rename(r.list, "nope", "x"), /gone/); assert.throws(() => L.rename(r.list, a.id, " "), /name/);
  const l2 = L.rename(r.list, a.id, "Alpha"); assert.deepStrictEqual(l2.map((l) => l.name), ["Alpha", "B"]); assert.strictEqual(L.rename(r.list, a.id, "a")[0].name, "a"); // own name, other capitals: fine
  assert.deepStrictEqual(L.remove(l2, b.id).map((l) => l.name), ["Alpha"]); assert.strictEqual(L.remove(l2, "nope").length, 2);
});
t("cleanList survives a damaged file (duplicates, garbage, missing ids)", () => {
  const good = { id: "x", name: "One", windows: [W("a")] };
  const r = L.cleanList([good, good, { ...good, id: "x", name: "Two" }, null, 5, { name: "no windows", windows: [] }, { windows: [W("a")] }, { name: "NoId", windows: [W("q")] }]);
  assert.deepStrictEqual(r.map((l) => l.name), ["One", "Two", "NoId"]); assert.strictEqual(new Set(r.map((l) => l.id)).size, 3); assert.deepStrictEqual(L.cleanList(undefined), []);
});
t("bounds: numbers only, maximised flag, optional position", () => {
  assert.strictEqual(L.cleanBounds({ width: "a", height: 5 }), null); assert.deepStrictEqual(L.cleanBounds({ width: 800.4, height: 600, maximized: 1 }), { width: 800, height: 600, maximized: true });
  assert.deepStrictEqual(L.cleanBounds({ x: -1920.2, y: 10, width: 800, height: 600 }), { x: -1920, y: 10, width: 800, height: 600, maximized: false }); // a second monitor on the left
});
t("describe and search (by name, by tab title, all words, name hits first)", () => {
  const titles = { a: "Timeline · Main", b: "Mira the Smith", c: "Tavern", d: "Harbour" }; const tt = (l) => titles[l] || l;
  let r = L.save([], "Writing", [W("a", "b")]); r = L.save(r.list, "Playing", [W("c"), W("d")]); r = L.save(r.list, "Mira session", [W("d")]);
  const d = L.describe(r.list[1], tt); assert.strictEqual(d.windows, 2); assert.strictEqual(d.tabs, 2); assert.deepStrictEqual(d.lines, ["Tavern", "Harbour"]);
  assert.deepStrictEqual(L.search(r.list, "", tt).map((l) => l.name), ["Writing", "Playing", "Mira session"]);
  assert.deepStrictEqual(L.search(r.list, "mira", tt).map((l) => l.name), ["Mira session", "Writing"]); // name hit first, then the layout that has Mira open
  assert.deepStrictEqual(L.search(r.list, "tavern harbour", tt).map((l) => l.name), ["Playing"]); assert.deepStrictEqual(L.search(r.list, "zzz", tt), []);
});
t("boot text round-trips (also non-ASCII) and rejects garbage", () => {
  const tabs = [{ hist: ["home", "Ünïcode ⚔ page"], i: 1 }, { hist: ["timeline:t1"], i: 0 }]; const s = L.encodeBoot(tabs, 1);
  assert.ok(/^[A-Za-z0-9_-]+$/.test(s), "URL safe"); assert.deepStrictEqual(L.decodeBoot(s), { tabs, active: 1 });
  assert.strictEqual(L.decodeBoot("@@@"), null); assert.strictEqual(L.decodeBoot(""), null); assert.strictEqual(L.decodeBoot(Buffer.from('{"tabs":5}').toString("base64url")), null); assert.strictEqual(L.encodeBoot([], 0), "");
});
console.log(failed ? `\n${failed} FAILED` : "\nall ok"); process.exit(failed ? 1 : 0);
