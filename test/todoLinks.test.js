/** Linked to-dos: where a link sits in a container (own items and links mixed by order), and how orders are computed. */
const TD = require("../src/todos");
let failed = 0; const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + JSON.stringify(a) + " != " + JSON.stringify(b))); if (!ok) failed++; };
const mk = (items) => ({ lists: [{ id: "A", groups: [{ id: "g1" }] }, { id: "B", groups: [] }], items });
const it = (id, list, group, order, extra = {}) => ({ id, list, group, order, text: id, type: "task", level: 0, ...extra });
const d = mk([it("a1", "A", "g1", 1), it("a2", "A", "g1", 2), it("a3", "A", "g1", 3), it("b1", "B", null, 10, { also: [{ list: "A", group: "g1" }] }), it("b2", "B", null, 11, { also: [{ list: "A", group: "g1", order: 1.5 }] })]);
eq("links without a place come after the own items; with a place they sit between", TD.containerRows(d, "A", "g1").map((r) => r.id), ["a1", "b2", "a2", "a3", "b1"]);
eq("rows that are links carry _ref", TD.containerRows(d, "A", "g1").filter((r) => r._ref).map((r) => r.id), ["b2", "b1"]);
eq("a link shows at level 0", TD.containerRows(d, "A", "g1").every((r) => r.level === 0), true);
eq("orderAfter the first row lies between it and the next", TD.orderAfter(d, "A", "g1", "a1"), 1.25);
eq("orderAfter nothing = the end", TD.orderAfter(d, "A", "g1", null) > TD.containerRows(d, "A", "g1").slice(-1)[0].order, true);
eq("orderBefore the first row is smaller than it", TD.orderBefore(d, "A", "g1", "a1") < 1, true);
eq("an empty container starts at 0", TD.orderAfter(mk([]), "A", "g1", null), 0);
eq("also keeps a numeric order, drops junk", (() => { const t = TD.normalize({ lists: [{ id: "A" }, { id: "B" }, { id: "C" }], items: [{ id: "x", list: "B", also: [{ list: "A", group: null, order: "2.5" }, { list: "C", group: null, order: "abc" }] }] }); return t.items[0].also; })(), [{ list: "A", group: null, order: 2.5 }, { list: "C", group: null }]);
if (failed) { console.log(failed + " failed"); process.exit(1); } console.log("ok");
