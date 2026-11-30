const assert = require("assert"); const fs = require("fs"), os = require("os"), path = require("path");
const T = require("../src/todos"); const { Workspace } = require("../src/store");
const ok = (n) => console.log("  ok   " + n);

// defaults: kinds + the five templates, Session prep with the eight optional groups
let d = T.normalize(null);
assert.strictEqual(d.kinds.length, 10); assert.strictEqual(d.templates.length, 5);
const sp = d.templates.find((t) => t.id === "tpl_session"); assert.deepStrictEqual(sp.groups.map((g) => g.name), ["Kodex lore", "Kurator session notes", "Concept art", "Music", "SFX", "Game mechanics", "Battlemaps", "Encounters"]); assert(sp.groups.every((g) => g.optional));
ok("defaults: work kinds and templates (Session prep has the 8 optional groups)");

// dates
assert.strictEqual(T.daysBetween("2026-11-13", "2026-11-22"), 9); assert.strictEqual(T.addDays("2026-11-28", 5), "2026-12-03"); assert.strictEqual(T.weekday("2026-11-13"), 5);
ok("date helpers");

// template -> list: optional groups left out, own groups and sub-groups
const tpl = { id: "t", name: "Prep", color: "purple", icon: "🎲", groups: [{ id: "a", name: "Music", kind: "music", optional: true, children: [{ id: "a0", name: "Scene 1" }] }, { id: "b", name: "SFX", kind: "sfx", optional: true, children: [] }] };
const l1 = T.listFromTemplate(tpl, { name: "Session 14", due: { mode: "session", session: "s1" }, picks: { b: false }, extra: [{ name: "Finale", kind: "fight" }] });
assert.deepStrictEqual(l1.groups.map((g) => g.name + (g.parent ? "^" : "")), ["Music", "Scene 1^", "Finale"]); assert.strictEqual(l1.groups[1].kind, "music"); assert.strictEqual(l1.color, "purple");
const deep = { id: "d", name: "Deep", color: "gray", icon: "x", groups: [{ id: "g1", name: "Core", kind: "dev", optional: true, children: [{ id: "g2", name: "Kodex", kind: null, children: [{ id: "g3", name: "Plugins", children: [] }] }, { id: "g4", name: "Kurator", children: [] }] }] };
const dl = T.listFromTemplate(T.normalize({ templates: [deep], templatesSeeded: true }).templates[0], { name: "D", picks: { g4: false } }); const byN = (n) => dl.groups.find((g) => g.name === n);
assert.ok(byN("Plugins").parent === byN("Kodex").id && byN("Kodex").parent === byN("Core").id && !byN("Core").parent && !byN("Kurator"), "nested template -> nested groups, unticked node left out");
assert.strictEqual(byN("Plugins").kind, "dev", "sub-groups take the kind of their parent"); assert.deepStrictEqual(T.descendants(dl, byN("Core").id).sort(), [byN("Kodex").id, byN("Plugins").id].sort());
const rt = T.templateFromList(dl, "R"); assert.strictEqual(rt.groups[0].children[0].children[0].name, "Plugins", "template from a list keeps the whole tree");
const back = T.templateFromList(l1, "My prep"); assert.deepStrictEqual(back.groups.map((g) => g.name), ["Music", "Finale"]); assert.strictEqual(back.groups[0].children[0].name, "Scene 1");
ok("template -> list (optional groups, sub-groups, own groups) and list -> template");

// ops: put / merge / del with cascades; session removal detaches lists
d = T.normalize(null);
T.applyOps(d, [{ op: "put", coll: "sessions", value: { id: "s1", date: "2026-11-20", title: "Session 14" } }, { op: "put", coll: "sessions", value: { id: "s2", date: "2026-12-04", title: "Session 15" } },
  { op: "put", coll: "lists", value: { ...l1, id: "L1" } }]);
T.applyOps(d, [{ op: "put", coll: "items", value: { id: "i1", list: "L1", group: l1.groups[0].id, text: "Epic theme" } }, { op: "put", coll: "items", value: { id: "i2", list: "L1", text: "Rhex ⟦p1⟧ stats", type: "decision" } }, { op: "put", coll: "items", value: { id: "i3", list: "inbox", text: "loose" } }]);
assert.deepStrictEqual(d.items.map((i) => i.order), [0, 0, 0]); T.applyOps(d, [{ op: "put", coll: "items", value: { id: "i4", list: "L1", group: l1.groups[0].id, text: "second" } }]); assert.strictEqual(d.items.find((i) => i.id === "i4").order, 1);
assert.deepStrictEqual(d.items.find((i) => i.id === "i2").pages, ["p1"]);
T.applyOps(d, [{ op: "put", coll: "items", value: { id: "i1", done: true } }]); const i1 = d.items.find((i) => i.id === "i1"); assert(i1.done && i1.doneAt && i1.text === "Epic theme");
T.applyOps(d, [{ op: "put", coll: "items", value: { id: "i1", done: false } }]); assert.strictEqual(d.items.find((i) => i.id === "i1").doneAt, null);
assert.deepStrictEqual(T.stats(d, "L1"), { open: 3, done: 0, total: 3, now: 0 });
ok("ops: add / merge / done timestamps / order / link ids / stats");

// due, next date, review, calendar
const today = "2026-11-13";
assert.deepStrictEqual([T.dueOf(d, d.lists[0]).date, T.dueOf(d, d.lists[0]).source], ["2026-11-20", "session"]);
let nd = T.nextDate(d, today); assert.strictEqual(nd.kind, "session"); assert.strictEqual(nd.days, 7); assert.strictEqual(nd.open, 3);
T.applyOps(d, [{ op: "put", coll: "lists", value: { id: "L2", name: "Painting", due: { mode: "date", date: "2026-11-16" }, color: "orange" } }]);
nd = T.nextDate(d, today); assert.strictEqual(nd.kind, "list"); assert.strictEqual(nd.title, "Painting"); assert.strictEqual(nd.days, 3);
assert.deepStrictEqual(T.onDay(d, "2026-11-20").map((x) => x.type + ":" + x.title), ["session:Session 14", "list:Session 14"]);
assert.strictEqual(T.needsReview(d, today).length, 0); assert.deepStrictEqual(T.needsReview(d, "2026-11-21").map((l) => l.id), ["L1", "L2"]);
T.applyOps(d, [{ op: "put", coll: "lists", value: { id: "L1", snoozeUntil: "2026-11-21" } }]); assert.deepStrictEqual(T.needsReview(d, "2026-11-21").map((l) => l.id), ["L2"]);
T.applyOps(d, [{ op: "put", coll: "lists", value: { id: "L2", archived: true } }]); assert.strictEqual(T.needsReview(d, "2026-11-21").length, 0); assert(d.lists.find((l) => l.id === "L2").archivedAt);
ok("due dates, next date for the top bar, calendar marks, 'have you done that?' (snooze, archive)");
T.applyOps(d, [{ op: "del", coll: "sessions", id: "s1" }]); assert.deepStrictEqual(d.lists.find((l) => l.id === "L1").due, { mode: "none" });
T.applyOps(d, [{ op: "del", coll: "lists", id: "L1" }]); assert(!d.items.some((i) => i.list === "L1")); assert(d.items.some((i) => i.list === "inbox"));
ok("deleting a session detaches its lists; deleting a list removes its items (not the Inbox)");

// kinds
d = T.normalize(null); T.applyOps(d, [{ op: "put", coll: "lists", value: { ...l1, id: "L1" } }, { op: "put", coll: "items", value: { id: "a", list: "L1", group: l1.groups[1].id, text: "x" } }, { op: "put", coll: "items", value: { id: "b", list: "L1", text: "y" } }]);
assert.strictEqual(T.kindOf(d, d.items[0]), "music"); assert.strictEqual(T.kindOf(d, d.items[1]), null); assert.strictEqual(T.colorOf(d, d.items[0]), "purple"); assert.strictEqual(T.colorOf(d, d.items[1]), "purple");
ok("kind of an item = its (sub-)group's kind");

// links in text
assert.strictEqual(T.toTyped("Rhex ⟦p1⟧ und ⟦p2⟧", (id) => ({ p1: "Rhex Voss", p2: "Aetherspine" }[id])), "Rhex @Rhex Voss und @Aetherspine");
assert.strictEqual(T.fromTyped("Rhex @Rhex Voss und @Aetherspine", { "Rhex Voss": "p1", Rhex: "p9", Aetherspine: "p2" }), "Rhex ⟦p1⟧ und ⟦p2⟧");
const L2 = T.normalize({ lists: [{ id: "x", name: "x" }], items: [{ id: "q", list: "x", text: "see ⟦pg⟧" }, { id: "w", list: "x", text: "done ⟦pg⟧", done: true }] });
assert.deepStrictEqual(T.itemsLinking(L2, "pg").map((i) => i.id), ["q"]);
ok("page links in item text (typed <-> stored, open to-dos of a page)");

// paste parser: a messy list as pasted from Notion
const items = T.parsePaste(`Tavern music + sfx?\nInsert the quick intro!\n\n* DM tool\nLog music and sfx\n* [Example site](http://example.com)\n* Before act end\n   * Animated intro\n   * ~~Paint the cube~~\nSession prep:\nComplete act 1\nMusic:\n   * Soundtrack idea\n* \n- [x] done one\n- [ ] open`);
assert.deepStrictEqual(items.map((i) => [i.text, i.type, i.done, i.level].join("|")), ["Tavern music + sfx?|decision|false|0", "Insert the quick intro!|task|false|0", "DM tool|task|false|0", "Log music and sfx|task|false|0", "Example site|task|false|0", "Before act end|task|false|0", "Animated intro|task|false|1", "Paint the cube|task|true|1", "Session prep|head|false|0", "Complete act 1|task|false|0", "Music|head|false|0", "Soundtrack idea|task|false|1", "done one|task|true|0", "open|task|false|0"]);
ok("paste: indentation = level, ~~struck~~ = done, 'Name:' = header, '?' = decision, links keep their label, empty bullets skipped");

// page checkboxes
const doc = { type: "doc", content: [{ type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph", content: [{ type: "text", text: "Karte malen" }] }] }, { type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "Musik" }] }] }] }] };
const pt = T.pageTasks(doc); assert.deepStrictEqual(pt.map((x) => [x.text, x.checked]), [["Karte malen", false], ["Musik", true]]);
assert(T.setPageTask(doc, pt[0].key, true)); assert.strictEqual(doc.content[0].content[0].attrs.checked, true); assert(!T.setPageTask(doc, "0:zzz", false));
{
  const P = (t) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
  const d2 = { type: "doc", content: [{ type: "toggle", attrs: { open: true, level: 2, check: false }, content: [P("Mining comp"), P("body")] }, { type: "toggle", attrs: { open: true, level: 0, check: null }, content: [P("plain")] }, { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true, level: 1 }, content: [P("Big one")] }] }] };
  const t2 = T.pageTasks(d2); assert.deepStrictEqual(t2.map((x) => [x.text, x.checked]), [["Mining comp", false], ["Big one", true]], "a toggle with a box counts, a toggle without does not");
  assert(T.setPageTask(d2, t2[0].key, true)); assert.strictEqual(d2.content[0].attrs.check, true); assert.strictEqual(d2.content[0].attrs.level, 2, "level stays");
  assert(/^☑ Mining comp/.test(T.docToText(d2).split("\n")[0]), "plain text shows the box");
}
ok("checkboxes in pages: listed and toggled by key (a changed text does not match)");

// store: file round-trip, ops, page tasks
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-todo-")); const ws = new Workspace(dir); ws.init("T");
assert(!fs.existsSync(path.join(dir, "todos.json"))); assert.strictEqual(ws.todos().templates.length, 5);
ws.todoOps([{ op: "put", coll: "items", value: { id: "z1", list: "inbox", text: "hello" } }]); assert(fs.existsSync(path.join(dir, "todos.json")));
const ws2 = new Workspace(dir); assert.strictEqual(ws2.todos().items[0].text, "hello"); assert.strictEqual(ws2.todos().templates.length, 5);
ws.savePage({ id: "pg1", kind: "page", title: "Rhex", type: "page", tags: [], props: [], relations: [], doc }); const pts = ws.pageTasks(); assert.strictEqual(pts.length, 1); assert.strictEqual(pts[0].tasks.length, 2);
assert(ws.setPageTask("pg1", pts[0].tasks[1].key, false)); assert.strictEqual(ws.getPage("pg1").doc.content[0].content[1].attrs.checked, false); assert(!ws.setPageTask("pg1", "9:x", true));
fs.rmSync(dir, { recursive: true, force: true }); ok("store: todos.json round trip, defaults after reload, page checkbox toggle");

// --- template trees (outline editor)
{
  const n = (id, ch = []) => ({ id, name: id, kind: null, optional: true, children: ch });
  const tree = () => [n("main", [n("s1", [n("ss1")]), n("s2", [n("ss2", [n("ss3"), n("ss4")])])])];
  const shape = (g) => T.treeFlat(g).map((e) => "  ".repeat(e.depth) + e.node.id).join("|");
  let r = T.treeMove(tree(), ["ss1"], "s2", "inside"); assert.ok(r.ok); assert.strictEqual(shape(r.groups), "main|  s1|  s2|    ss2|      ss3|      ss4|    ss1", "drop onto a group nests it as the last child");
  r = T.treeMove(tree(), ["ss4"], "s1", "before"); assert.strictEqual(shape(r.groups), "main|  ss4|  s1|    ss1|  s2|    ss2|      ss3", "before / after = sibling");
  r = T.treeMove(tree(), ["ss3", "ss4"], null); assert.strictEqual(shape(r.groups), "main|  s1|    ss1|  s2|    ss2|ss3|ss4", "no target = end of the top level, several at once");
  assert.strictEqual(T.treeMove(tree(), ["main"], "ss1", "inside").ok, false, "never into itself / its own sub-groups");
  assert.strictEqual(T.treeMove(tree(), ["s2"], "ss1", "inside").ok, false, "max depth is enforced");
  assert.deepStrictEqual(T.treeTop(tree(), ["s2", "ss3", "s1"]), ["s1", "s2"], "a selected group carries its selected sub-groups along");
  r = T.treeMove(tree(), ["s2", "ss3"], "s1", "before"); assert.strictEqual(shape(r.groups), "main|  s2|    ss2|      ss3|      ss4|  s1|    ss1", "moving a group with a selected child moves it once");
  const copy = T.freshTree([tree()[0].children[1]]); assert.strictEqual(copy[0].name, "s2"); assert.notStrictEqual(copy[0].id, "s2"); assert.strictEqual(copy[0].children[0].children.length, 2, "paste copy: same names, new ids, whole subtree");
  r = T.treeInsert(tree(), "s1", copy); assert.ok(r.ok); assert.strictEqual(T.treeFlat(r.groups).filter((e) => e.node.name === "s2").length, 2);
  assert.strictEqual(shape(T.treeRemove(tree(), ["s2", "ss3"])), "main|  s1|    ss1", "delete takes the sub-groups with it");
  assert.strictEqual(T.treeFind(T.treeSet(tree(), ["s1", "s2"], { kind: "music" }), "s2").node.kind, "music");
  assert.strictEqual(T.normalize({ templates: [{ id: "x", name: "x", groups: [{ id: "a", name: "a", off: true, children: [] }] }], templatesSeeded: true }).templates[0].groups[0].off, true, "off (unticked by default) survives normalize");
  // ---- priority steps + rich items
  {
    const mk = (id, o = {}) => ({ id, level: 0, order: 0, type: "task", ...o });
    const ids = (l) => T.arrange(l).map((i) => i.id).join(",");
    const list = [mk("a", { order: 1 }), mk("b", { order: 2, prio: 2 }), mk("h", { order: 3, type: "head" }), mk("c", { order: 4 }), mk("c1", { order: 5, level: 1, prio: -1 }), mk("c2", { order: 6, level: 1, prio: 1 }), mk("d", { order: 7, prio: 1 }), mk("e", { order: 8, now: true })];
    assert.strictEqual(ids(list), "b,a,h,e,d,c,c2,c1", "★ first, then higher steps; headers stay in place and split the list; indented items follow their parent and sort among themselves");
    assert.strictEqual(ids([mk("x", { order: 1 }), mk("y", { order: 2 })]), "x,y", "equal priority keeps the manual order");
    assert.strictEqual(T.byRank(mk("p", { order: 1, prio: 1 }), mk("q", { order: 2 })) < 0, true);
    const d = T.applyOps({ items: [], lists: [], sessions: [], kinds: [], templates: [] }, [{ op: "put", coll: "items", value: { id: "x", text: "t", prio: 9 } }, { op: "put", coll: "items", value: { id: "y", text: "t", prio: -2 } }, { op: "put", coll: "items", value: { id: "z", text: "t" } }]);
    assert.deepStrictEqual(d.items.map((i) => i.prio), [3, -2, undefined], "priority is clamped to ±3; normal priority is not stored");
    T.applyOps(d, [{ op: "put", coll: "items", value: { id: "x", prio: 0 } }]); assert.strictEqual(d.items[0].prio, undefined, "back to normal removes it");
    const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "one" }, { type: "hardBreak" }, { type: "text", text: "two" }] }] };
    assert.strictEqual(T.normDoc(doc) !== null && T.docToText(doc), "one\ntwo", "a two-line paragraph is a rich item");
    assert.strictEqual(T.normDoc({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "plain" }] }] }), null, "one plain line needs no document");
  }
  // ---- quick add: destinations, fuzzy search, "!" priority
  {
    const d = { items: [], sessions: [], kinds: [], templates: [], lists: [
      { id: "l1", name: "Session 14 prep", archived: false, order: 1, groups: [{ id: "g1", name: "Music", parent: null, order: 1 }, { id: "g2", name: "calm version", parent: "g1", order: 1 }, { id: "g3", name: "Maps", parent: null, order: 2 }] },
      { id: "l2", name: "Tool work", archived: false, order: 2, groups: [{ id: "g4", name: "Bugs", parent: null, order: 1 }] },
      { id: "l3", name: "Old", archived: true, order: 3, groups: [] }] };
    const ds = T.destinations(d); const label = (x) => x.path.join(" > ");
    assert.deepStrictEqual(ds.map(label), ["Inbox", "Session 14 prep", "Session 14 prep > Music", "Session 14 prep > Music > calm version", "Session 14 prep > Maps", "Tool work", "Tool work > Bugs"], "Inbox, every active list, every group and sub-group (archived lists left out)");
    assert.strictEqual(label(T.rankDestinations(ds, "s14 mu")[0]), "Session 14 prep > Music", "'s14 mu' finds Session 14 prep > Music first");
    assert.deepStrictEqual(T.rankDestinations(ds, "zz"), [], "nothing matches");
    const used = { [ds[4].key]: { n: 5, last: Date.now() } };
    assert.strictEqual(label(T.rankDestinations(ds, "bug")[0]), "Tool work > Bugs", "a word of the last part");
    assert.strictEqual(label(T.rankDestinations(ds, "", used)[0]), "Session 14 prep > Maps", "what you used lately comes first when nothing is typed");
    assert.strictEqual(label(T.rankDestinations(ds, "ma", used)[0]), "Session 14 prep > Maps");
    assert.deepStrictEqual(T.splitBang("buy tokens !!"), { text: "buy tokens", prio: 2 });
    assert.deepStrictEqual(T.splitBang("Call Rhex!!!"), { text: "Call Rhex", prio: 3 }, "attached too");
    assert.deepStrictEqual(T.splitBang("hello"), { text: "hello", prio: 0 });
    assert.deepStrictEqual(T.splitBang("!!"), { text: "!!", prio: 0 }, "only bangs stay text");
  }
  // ---- moving a group of a list
  {
    const gs = () => [{ id: "a", name: "A", parent: null, order: 0 }, { id: "a1", name: "A1", parent: "a", order: 0 }, { id: "a2", name: "A2", parent: "a", order: 1 }, { id: "b", name: "B", parent: null, order: 1 }, { id: "c", name: "C", parent: null, order: 2 }];
    const shape = (g) => { const kids = (p) => g.filter((x) => (x.parent || null) === p).sort((x, y) => x.order - y.order).map((x) => x.name + (kids(x.id).length ? "(" + kids(x.id).join(",") + ")" : "")); return kids(null).join(" "); };
    assert.strictEqual(shape(gs()), "A(A1,A2) B C");
    assert.strictEqual(shape(T.moveGroup(gs(), "b", "a", "inside").groups), "A(A1,A2,B) C", "inside = last sub-group");
    assert.strictEqual(shape(T.moveGroup(gs(), "c", "a1", "before").groups), "A(C,A1,A2) B", "before a sub-group takes its parent");
    assert.strictEqual(shape(T.moveGroup(gs(), "a", "c", "after").groups), "B C A(A1,A2)", "a group moves with its sub-groups");
    assert.strictEqual(shape(T.moveGroup(gs(), "a2", null).groups), "A(A1) B C A2", "no target = end of the top level");
    assert.strictEqual(T.moveGroup(gs(), "a", "a1", "inside").ok, false, "never into its own sub-group");
    assert.strictEqual(T.moveGroup(gs(), "a", "a", "before").ok, false);
  }
  // ---- free colours of groups
  {
    const data = T.normalize(null); const tpl = { id: "t", name: "T", icon: "✅", color: "blue", groups: [{ id: "n1", name: "Main", kind: "music", color: "red", children: [{ id: "n2", name: "Sub", children: [] }] }, { id: "n3", name: "Plain", kind: "art", children: [] }] };
    const l = T.listFromTemplate(tpl, { name: "L" }); const list = { ...l, groups: l.groups };
    const gm = list.groups.find((g) => g.name === "Main"), gs = list.groups.find((g) => g.name === "Sub"), gp = list.groups.find((g) => g.name === "Plain");
    assert.strictEqual(gm.color, "red", "the template colour comes along");
    assert.strictEqual(T.groupColor(data, list, gm), "red"); assert.strictEqual(T.groupColor(data, list, gs), "red", "a sub-group takes its parent's colour");
    assert.strictEqual(T.groupColor(data, list, gp), T.kindById(data, "art").color, "no own colour: the kind's colour");
    gs.color = "green"; assert.strictEqual(T.groupColor(data, list, gs), "green", "its own colour wins");
    assert.strictEqual(T.normalize({ lists: [{ id: "x", name: "x", groups: [{ id: "g", name: "g", color: "nonsense" }] }] }).lists[0].groups[0].color, null, "unknown colours are dropped");
    assert.strictEqual(T.templateFromList({ ...list, name: "L", icon: "✅", color: "blue" }, "copy").groups[0].color, "red", "saving a list as a template keeps the colours");
  }
}
{ // links: one item shown in several lists
  const d = T.normalize({ lists: [{ id: "a", name: "A", groups: [{ id: "g", name: "G" }] }, { id: "b", name: "B", groups: [{ id: "h", name: "H" }] }], items: [{ id: "i1", list: "a", group: "g", text: "Paint the dragon", also: [{ list: "b", group: "h" }, { list: "b", group: "h" }, { list: "a", group: "g" }, { list: "inbox" }, { list: "gone" }] }, { id: "i2", list: "b", group: "h", text: "own" }] });
  assert.deepStrictEqual(d.items[0].also, [{ list: "b", group: "h" }], "duplicates, its own place, the Inbox and unknown lists are dropped");
  assert.strictEqual(T.linkedAt(d, "b", "h").length, 1); assert.strictEqual(T.itemsIn(d, "b").length, 2);
  assert.strictEqual(T.stats(d, "b").open, 1, "plain stats count items at home only (so sums over all lists count each item once)");
  assert.strictEqual(T.stats(d, "b", true).open, 2, "…with linked items they count in the list itself");
  assert.strictEqual(T.stats(d, "a").open + T.stats(d, "b").open, 2, "the sum over all lists has no doubles");
  T.applyOps(d, [{ op: "put", coll: "lists", value: { id: "b", groups: [] } }]); assert.deepStrictEqual(d.items[0].also, [{ list: "b", group: null }], "a link into a removed group falls back to the list");
  T.applyOps(d, [{ op: "put", coll: "items", value: { id: "i1", list: "b", group: null } }]); assert.ok(!d.items[0].also, "moving the item to the place it was linked to makes the link redundant");
  T.applyOps(d, [{ op: "put", coll: "items", value: { id: "i1", also: [{ list: "a", group: "g" }] } }]); T.applyOps(d, [{ op: "del", coll: "lists", id: "a" }]); assert.ok(!d.items.find((i) => i.id === "i1").also, "deleting a list drops links into it");
  ok("links into other lists");
}
console.log("todos ok");
