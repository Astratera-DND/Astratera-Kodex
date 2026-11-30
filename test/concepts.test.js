const C = require("../src/concepts");
let failed = 0; const check = (name, ok, extra) => { console.log((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  -> " + extra)); if (!ok) failed++; };

// defaults, untouched
const d = C.cats({});
check("defaults: 8 main categories with icon and colour", d.length === 8 && d.every((c) => c.icon && C.COLORS.includes(c.color) && !c.parent), JSON.stringify(d.map((c) => c.id)));
check("an own (even empty) list replaces the defaults", C.cats({ conceptCats: [] }).length === 0 && C.cats({ conceptCats: [{ id: "a", name: "A" }] }).length === 1, "");
check("the defaults are copies", (() => { const x = C.cats({}); x[0].name = "changed"; return C.cats({})[0].name !== "changed"; })(), "");

// normalising: bad parent, cycles, depth
const n = C.normCats([{ id: "a", name: "A", parent: "b" }, { id: "b", name: "B", parent: "a" }, { id: "c", name: "C", parent: "zzz" }, { id: "a", name: "dup" }, { name: "no id" }, { id: "d", name: " " }]);
check("cycle and unknown parent become main categories, duplicates / nameless dropped", n.length === 3 && n.every((c) => c.parent === null || c.id === "b" || c.id === "a") && !n.some((c) => c.id === "d"), JSON.stringify(n));
check("a cycle never survives", n.every((c) => C.pathOf(n, c.id).length < 4), JSON.stringify(n));

// add / update / remove / nudge / parent choices
let l = C.cats({});
let r = C.addCat(l, { name: "Ship types", parent: "ships" }); l = r.list;
check("addCat puts a sub-category under its parent, last", C.childrenOf(l, "ships").map((c) => c.name).join() === "Ship types" && r.id, "");
r = C.addCat(l, { name: "Freighters", parent: r.id }); l = r.list;
check("any depth works; the path is root-first", C.pathOf(l, r.id).join() === "ships," + C.childrenOf(l, "ships")[0].id + "," + r.id && C.labelOf(l, r.id) === "Ships & Travel › Ship types › Freighters", C.labelOf(l, r.id));
check("a sub-category inherits the colour and icon of its parent", C.colorOf(l, r.id) === "orange" && C.iconOf(l, r.id) === ":rocket:", C.colorOf(l, r.id));
const sub = C.childrenOf(l, "ships")[0].id;
check("subtreeIds = the category and everything below", C.subtreeIds(l, "ships").length === 3 && C.subtreeIds(l, sub).length === 2, "");
check("parentChoices never offers the category itself or its subtree", !C.parentChoices(l, sub).some((c) => c.id === sub || c.id === r.id) && C.parentChoices(l, sub).some((c) => c.id === "gear"), "");
check("moving a category under its own child is refused (becomes top level)", C.updateCat(l, sub, { parent: r.id }).find((c) => c.id === sub).parent === null || C.pathOf(C.updateCat(l, sub, { parent: r.id }), r.id).length <= 3, "");
l = C.nudgeCat(l, "survival", -1); check("nudge moves a category up among its siblings", C.childrenOf(l, null).map((c) => c.id).indexOf("survival") === 4, C.childrenOf(l, null).map((c) => c.id).join());
const del = C.removeCat(l, sub); check("removeCat moves sub-categories and pages to the parent", del.moveTo === "ships" && C.find(del.list, r.id).parent === "ships" && !C.find(del.list, sub), JSON.stringify(del.moveTo));
check("removing a main category sends its pages to Unsorted", C.removeCat(l, "ships").moveTo === null, "");

// pages
const pages = [
  { id: "1", type: "concept", title: "Currency", conceptCat: "economy", order: 1 },
  { id: "2", type: "concept", title: "Warp drive", conceptCat: "ships", order: 2 },
  { id: "3", type: "concept", title: "Freight law", conceptCat: r.id, order: 3 },
  { id: "4", type: "concept", title: "Orphan", conceptCat: "deleted-cat", order: 4 },
  { id: "5", type: "concept", title: "Nothing", order: 5 },
  { id: "6", type: "npc", title: "Not a concept", conceptCat: "ships" },
];
check("conceptsOf only takes the type concept", C.conceptsOf(pages).length === 5, "");
check("a deleted category counts as unsorted", C.inCategory(pages, l, null).map((p) => p.id).join() === "4,5", C.inCategory(pages, l, null).map((p) => p.id).join());
check("inTree includes sub-categories", C.inTree(pages, l, "ships").map((p) => p.id).join() === "2,3", C.inTree(pages, l, "ships").map((p) => p.id).join());
const cn = C.counts(pages, l);
check("counts: own, all (with sub), unsorted and total", cn.ships.own === 1 && cn.ships.all === 2 && cn[""].own === 2 && cn["*"].own === 5 && cn.economy.all === 1, JSON.stringify(cn.ships));

// suggestions (German + English titles)
const ok = (t, id) => C.suggestCat(t, d) === id;
check("suggestions follow the title words", ok("Währung", "economy") && ok("Waffen", "gear") && ok("Raumschiffe", "ships") && ok("Sauerstoff", "survival") && ok("Kommunikation", "communication") && ok("Energie", "energy") && ok("Werbespots", "flavor") && ok("Weapon rules", "gear") && ok("Oxygen", "survival"), "");
check("no match = null; missing categories are never suggested", C.suggestCat("Something else", d) === null && C.suggestCat("Waffen", [{ id: "economy" }]) === null, "");

// splitting an old page
const tg = (title, ...body) => ({ type: "toggle", attrs: {}, content: [{ type: "paragraph", content: [{ type: "text", text: title }] }, ...body.map((t) => (typeof t === "string" ? { type: "paragraph", content: [{ type: "text", text: t }] } : t))] });
const src = { id: "SRC", doc: { type: "doc", content: [tg("Money", "Gold = GP"), tg("Weapons", tg("Rules", "Roll d20"), "Intro"), tg("Empty"), tg("", "Newsticker are shown at hubs."), { type: "paragraph" }, { type: "paragraph", content: [{ type: "text", text: "A stray line" }] }] } };
const plan = C.planSplit(src, d, new Set(["SRC#0"]));
check("split: one concept per toggle with text, empty ones skipped", plan.map((p) => p.title).join("|") === "Money|Weapons|Newsticker are shown at hubs|Loose text", plan.map((p) => p.title).join("|"));
check("split: nested toggles stay inside, the title line is not repeated", plan[1].doc.content.length === 2 && plan[1].doc.content[0].type === "toggle" && !JSON.stringify(plan[1].doc).includes('"Weapons"'), JSON.stringify(plan[1].doc).slice(0, 200));
check("split: category suggested, already-made ones flagged", plan[0].existing === true && plan[1].cat === "gear" && plan[2].cat === "communication" && plan[3].cat === null, JSON.stringify(plan.map((p) => [p.cat, p.existing])));
console.log(failed ? failed + " failed" : "concepts ok"); process.exit(failed ? 1 : 0);
