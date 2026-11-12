/** Unit tests: embedded items (item cards) become a section / dialogue topic of the page they are on – never an entity of their own. */
const assert = require("assert");
const X = require("../src/export"); const KI = require("../src/kuratorImport"); const KM = require("../src/kuratorMap");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const T = (s) => ({ type: "text", text: s }); const P = (...c) => ({ type: "paragraph", content: c.map((x) => (typeof x === "string" ? T(x) : x)) });
const BR = { type: "hardBreak" }; const sec = (role, title, ...b) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...b] });
const card = (id) => ({ type: "pageCard", attrs: { id, title: id, mode: "full" } }); const doc = (...c) => ({ type: "doc", content: c });
const pages = {
  gate: { id: "gate", title: "Gate", type: "city", doc: doc(P("Text."), card("lamp"), card("hospital")) },
  hospital: { id: "hospital", title: "Hospital", type: "district", placeParent: "gate", doc: doc(P("White."), card("doctor"), card("key")) },
  doctor: { id: "doctor", title: "Doctor", type: "npc", places: ["hospital"], doc: doc(sec("summary", "Summary", P("Tired.")), card("scalpel"), card("lamp")) },
  lamp: { id: "lamp", title: "Brass Lamp", type: "item", places: ["gate"], doc: doc(P("Glows faintly.", BR, T("Second line."))) },
  scalpel: { id: "scalpel", title: "Silver Scalpel", type: "item", doc: doc(sec("secrets", "Secrets", P("Cursed.")), P("Very sharp.")) },
  key: { id: "key", title: "Key", type: "item", doc: doc(P("")) },
};
const src = { name: "T", listPages: () => Object.values(pages).map((p) => ({ id: p.id, title: p.title, type: p.type, placeParent: p.placeParent || null, places: p.places || [] })), getPage: (id) => pages[id] || null, settings: () => ({}), timelineData: () => ({ timelines: [], players: [], events: [] }), getSynced: () => null };

t("plan: items are never residents or entities; they are listed as embedded, with their host", () => {
  const p = X.planExport(src, "gate", { types: ["*"] }); assert.deepStrictEqual(p.items.filter((i) => i.role !== "embedded").map((i) => i.id), ["gate", "hospital", "doctor"]);
  assert.deepStrictEqual(p.items.filter((i) => i.role === "embedded").map((i) => [i.id, i.hostId]), [["lamp", "gate"], ["key", "hospital"], ["scalpel", "doctor"], ["lamp", "doctor"]]);
  assert.ok(!p.types.item); assert.deepStrictEqual(X.planExport(src, "gate", { cards: false }).items.filter((i) => i.role === "embedded"), []);
});
t("package: no entity for an item; a location gets `beat:i_…`, an NPC `topic:i_…` (titled, with the item's text and breaks)", () => {
  const pkg = X.buildPackage(src, "gate", {}); assert.ok(!pkg.entities.some((e) => e.kind === "item"));
  const E = (id) => pkg.entities.find((e) => e.id === id); const g = E("gate").targets["beat:i_brass-lamp"];
  assert.deepStrictEqual([g.title, g.item, g.itemId, g.plain], ["Brass Lamp", true, "lamp", true]); assert.strictEqual(g.markdown, "Glows faintly.  \nSecond line.");
  const d = E("doctor").targets; assert.ok(d["topic:i_silver-scalpel"] && d["topic:i_brass-lamp"]); assert.strictEqual(d["topic:i_silver-scalpel"].plain, false); assert.ok(/\*\*Secrets\*\*/.test(d["topic:i_silver-scalpel"].markdown) && /Very sharp/.test(d["topic:i_silver-scalpel"].markdown));
  assert.ok(!E("hospital").targets["beat:i_key"]); assert.ok(pkg.warnings.some((w) => /Key: the item has no text/.test(w)));
  assert.ok(!/Brass Lamp/.test(E("gate").targets.description.markdown.replace(/\*\*\[Brass Lamp\][^\n]*/, ""))); // only the card's one-line reference stays in the text
});
t("options: hidden sections of an item follow the 'hidden' option; excluded items are left out", () => {
  const nohid = X.buildPackage(src, "gate", { hidden: false }).entities.find((e) => e.id === "doctor").targets["topic:i_silver-scalpel"]; assert.ok(!/Cursed/.test(nohid.markdown) && /Very sharp/.test(nohid.markdown));
  assert.ok(!X.buildPackage(src, "gate", { exclude: ["lamp"] }).entities.some((e) => e.targets && e.targets["beat:i_brass-lamp"]));
});
t("review: a plain item can be taken (its own page changes), a structured one only noted; nothing else is touched", () => {
  const pkg0 = X.buildPackage(src, "gate", {}); const g = pkg0.entities.find((e) => e.id === "gate").targets["beat:i_brass-lamp"]; const d = pkg0.entities.find((e) => e.id === "doctor").targets["topic:i_silver-scalpel"];
  const inc = { format: "astratera-kurator-export", entities: [
    { kuratorId: "loc_1", kodexId: "gate", kind: "location", name: "Gate", targets: { "beat:i_brass-lamp": { markdown: "Glows brightly.  \nThird line.", hash: KM.sha1("Glows brightly.  \nThird line."), base: g.hash, title: "Brass Lamp" } } },
    { kuratorId: "npc_1", kodexId: "doctor", kind: "npc", name: "Doctor", targets: { "topic:i_silver-scalpel": { markdown: "Changed", hash: KM.sha1("Changed"), base: d.hash, title: "Silver Scalpel" } } }] };
  const plan = KI.planImport(src, inc); const r0 = plan.entities[0].rows[0], r1 = plan.entities[1].rows[0];
  assert.deepStrictEqual([r0.status, r0.options, r0.defaultAction, r0.itemId], ["update", ["take", "both", "note", "skip"], "take", "lamp"]); assert.deepStrictEqual([r1.status, r1.options, r1.defaultAction], ["update", ["note", "skip"], "skip"]);
  const work = JSON.parse(JSON.stringify(pages)); const saved = {}; const s2 = { ...src, getPage: (id) => work[id] || null };
  const r = KI.applyImport({ src: s2, ws: { getPage: (id) => work[id], savePage: (p) => { work[p.id] = p; saved[p.id] = p; }, snapshotPage: () => {} } }, inc, {}); assert.ok(r.ok);
  const lamp = saved.lamp.doc; assert.ok(/Glows brightly/.test(JSON.stringify(lamp)) && lamp.content[0].content.filter((x) => x.type === "hardBreak").length === 1); assert.ok(!saved.gate || JSON.stringify(saved.gate.doc) === JSON.stringify(pages.gate.doc) || !/brightly/.test(JSON.stringify(saved.gate.doc)));
  assert.ok(!saved.scalpel); assert.ok(!/Changed/.test(JSON.stringify(saved.doctor ? saved.doctor.doc : "")));
  const noted = KI.applyImport({ src: s2, ws: { getPage: (id) => work[id], savePage: (p) => { work[p.id] = p; saved[p.id] = p; }, snapshotPage: () => {} } }, inc, { npc_1: { targets: { "topic:i_silver-scalpel": "note" } } }); assert.ok(noted.ok && /From Kurator: Silver Scalpel/.test(JSON.stringify(saved.doctor.doc)));
});
console.log(n + " passed");
