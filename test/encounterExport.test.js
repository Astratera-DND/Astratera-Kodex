const assert = require("assert"); const os = require("os"), path = require("path"), fs = require("fs");
const { Workspace } = require("../src/store"); const EXP = require("../src/export"); const ENC = require("../src/encounters"); const KM = require("../src/kuratorMap"); const KI = require("../src/kuratorImport");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "enc-exp-")); const ws = new Workspace(dir).init("Test world");
const P = (t, content) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
const sec = (role, title, text) => ({ type: "toggle", attrs: { open: true, level: 0, role }, content: [P(title), P(text)] });
const mk = (o) => { const pg = { id: o.id, title: o.title, kind: "page", parentId: null, type: o.type || "page", tags: o.tags || [], props: [], relations: o.relations || [], icon: null, cover: null, order: 1, doc: o.doc || { type: "doc", content: [{ type: "paragraph" }] } }; ws.savePage(pg); return pg; };
const card = (id) => ({ type: "pageCard", attrs: { id, title: "", mode: "full" } });
const gate = mk({ id: "gate", title: "Rust Gate", type: "venue" });
const doc = mk({ id: "doc", title: "Doctor", type: "npc", doc: { type: "doc", content: [P("Kind face.")] } });
const lamp = mk({ id: "lamp", title: "Brass Lamp", type: "item", doc: { type: "doc", content: [P("Glows faintly.")] } });
const fight = mk({ id: "fight", title: "Bridge fight", type: "battle", doc: ENC.battleDoc({ creatures: [] }) });
const e1 = mk({ id: "e1", title: "Broken Caravan", type: "encounter", tags: [{ label: "road", color: "gray" }], doc: { type: "doc", content: [sec("summary", "Summary", "A wagon on its side."), sec("hooks", "Hooks", "Who took the cargo?"), card("doc"), card("gate"), card("lamp"), card("fight")] } });
const e2 = mk({ id: "e2", title: "Toll Bridge", type: "encounter", doc: { type: "doc", content: [sec("description", "Description", "A troll wants coin."), card("doc")] } });
const e3 = mk({ id: "e3", title: "Hungry Wolves", type: "encounter", doc: { type: "doc", content: [sec("description", "Description", "Eyes in the dark.")] } });
const col = mk({ id: "col", title: "Road to Karthy", type: "collection", doc: ENC.setDoc({ ids: ["e1", "e2", "e3", "gone"] }) });
const src = { listPages: () => ws.listPages(), getPage: (id) => ws.getPage(id), getSynced: () => null, settings: () => ws.settings(), timelineData: () => ({ timelines: [], events: [], players: [] }), name: "Test world", appVersion: "t" };
// the index knows collections / blurbs
const metas = ws.listPages(); ok(metas.find((m) => m.id === "col").set.length === 4, "collection ids in the index"); ok(metas.find((m) => m.id === "e1").blurb.includes("wagon"), "blurb in the index"); ok(metas.find((m) => m.id === "col").props.some((p) => p.n === "Dice"), "collection columns");
// single encounter
let pkg = EXP.buildPackage(src, "e1", {}); const by = (id) => pkg.entities.find((e) => e.id === id);
ok(EXP.kindOf("encounter") === "encounter" && by("e1").kind === "encounter", "encounter entity");
ok(by("e1").summary === "A wagon on its side." && by("e1").targets.summary && by("e1").targets["beat:hooks"], "targets like a location: summary, beats");
ok(by("doc").kind === "npc" && by("doc").presentIn.join() === "e1" && by("e1").presentHere.join() === "doc", "NPC card = present in the encounter");
ok(by("gate").kind === "location" && by("gate").encounterId === "e1" && by("gate").parentId === null, "place card = location tied to the encounter");
ok(!by("fight") && pkg.warnings.some((w) => /battles stay in Kodex/.test(w)), "battle card is not exported (warning)");
ok(!by("lamp") && by("e1").targets["beat:i_brass-lamp"] && by("e1").targets["beat:i_brass-lamp"].item, "item card = section of the encounter");
ok(by("e1").encounter.collections[0].index === 1 && by("e1").encounter.collections[0].range === "1" , "collection membership: " + JSON.stringify(by("e1").encounter.collections));
ok(pkg.encounterCollections && pkg.encounterCollections[0].id === "col", "collections that contain the root travel along");
// collection as root
pkg = EXP.buildPackage(src, "col", {}); const names = pkg.entities.map((e) => e.name);
ok(!pkg.entities.some((e) => e.id === "col"), "the collection page is not an entity");
ok(["Broken Caravan", "Toll Bridge", "Hungry Wolves"].every((x) => names.includes(x)), "all encounters: " + names.join());
ok(pkg.entities.filter((e) => e.kind === "npc").length === 1 && pkg.entities.find((e) => e.id === "doc").presentIn.sort().join() === "e1,e2", "an NPC in two encounters is present in both");
const c = pkg.encounterCollections[0]; ok(c.name === "Road to Karthy" && c.entries.length === 4 && c.dice.label === "d4" && c.dice.kind === "exact", "4 slots (one encounter was deleted): d4 " + JSON.stringify(c.dice));
ok(c.entries.map((e) => e.index).join() === "1,2,3,4" && c.entries.slice(0, 3).every((e) => e.inPackage) && c.entries[3].missing === true && !c.entries[3].inPackage, "the deleted slot is flagged: " + JSON.stringify(c.entries[3]));
// a collection of three -> d6 with ranges
ws.savePage({ ...ws.getPage("col"), doc: ENC.setDoc({ ids: ["e1", "e2", "e3"] }) }); pkg = EXP.buildPackage(src, "col", {}); const c3 = pkg.encounterCollections[0];
ok(c3.dice.label === "d6" && c3.entries[1].from === 3 && c3.entries[1].to === 4 && c3.entries[2].from === 5, "3 encounters: d6, #2 = 3-4 " + JSON.stringify(c3.entries.map((e) => [e.from, e.to])));
ws.savePage({ ...ws.getPage("col"), doc: ENC.setDoc({ ids: ["e1", "e2", "e3", "gone"] }) }); pkg = EXP.buildPackage(src, "col", {});
ok(pkg.warnings.some((w) => /no longer exists/.test(w)), "missing encounter warned");
ok(EXP.fileBase(pkg).startsWith("road-to-karthy-"), "file name from the collection: " + EXP.fileBase(pkg));
const plan = EXP.planExport(src, "col", {}); ok(plan.items[0].role === "root" && plan.items.some((i) => i.role === "encounter"), "plan lists the encounters");
// exclude + residents off
pkg = EXP.buildPackage(src, "e1", { residents: false, cards: true }); ok(!pkg.entities.some((e) => e.id === "doc"), "residents switch");
// import back: kind encounter
const back = { format: "astratera-kurator-export", app: "kurator", context: { campaignId: "c", campaignName: "C" }, entities: [{ kuratorId: "k1", kodexId: "e2", kind: "encounter", name: "Toll Bridge", targets: { "beat:hooks": { markdown: "Pay or fight.", baseHash: "x" } } }] };
const planBack = KI.planImport(src, back, {});
ok(planBack.ok !== false && planBack.entities[0].kind === "encounter" && planBack.entities[0].link.pageId === "e2", "Kurator can send an encounter back to its page: " + JSON.stringify(planBack.entities[0] && planBack.entities[0].link));
// route of a collection: stored as relations of the page, in the index, and in the package
const col2 = mk({ id: "col2", title: "Road with route", type: "collection", doc: ENC.setDoc({ ids: ["e1", "e2"], route: { from: { pageId: "gate", text: "Rust Gate" }, to: { text: "Karthy" }, via: [{ pageId: "doc", text: "Doctor" }], note: "3 days" } }) });
const saved = ws.getPage("col2"); ok(saved.relations.filter((r) => r.name === "Route").map((r) => r.id).join() === "gate,doc", "route places become relations: " + JSON.stringify(saved.relations));
ok(ws.listPages().find((m) => m.id === "col2").places.includes("gate"), "…so the collection is found on that place");
ok(ws.listPages().find((m) => m.id === "col2").props.some((p) => p.n === "Route" && p.v === "Rust Gate → Doctor → Karthy"), "Route column in the index");
saved.doc = ENC.setDoc({ ids: ["e1", "e2"], route: { to: { text: "Karthy" } } }); ws.savePage(saved); ok(ws.getPage("col2").relations.filter((r) => r.name === "Route").length === 0, "removing the place from the route removes the relation");
saved.doc = col2.doc; ws.savePage(saved);
const pkgR = EXP.buildPackage(src, "col2", {}); const cr = pkgR.encounterCollections[0].route;
ok(cr && cr.from.name === "Rust Gate" && cr.from.placeId === "gate" && cr.to.name === "Karthy" && !cr.to.placeId && cr.via[0].name === "Doctor" && cr.note === "3 days", "the package carries the route: " + JSON.stringify(cr));
console.log(n + " encounter export checks passed");
