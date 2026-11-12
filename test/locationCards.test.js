/** Unit tests: location cards (a place written inside a place), NPC presence through cards, quotes as dialog, Kurator v120 package shape. */
const assert = require("assert");
const X = require("../src/export"); const QT = require("../src/quotes"); const KI = require("../src/kuratorImport"); const KM = require("../src/kuratorMap");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const txt = (s) => ({ type: "text", text: s }); const P = (...c) => ({ type: "paragraph", content: c.map((x) => (typeof x === "string" ? txt(x) : x)) });
const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
const card = (id, mode = "full") => ({ type: "pageCard", attrs: { id, title: id, mode } }); const doc = (...c) => ({ type: "doc", content: c });
const bullets = (...l) => ({ type: "bulletList", content: l.map((x) => ({ type: "listItem", content: [P(x)] })) });

// Liminal Gate (city) -- text + card Hospital (venue, own page, placeParent = Gate)
//   Hospital: card Doctor (npc, Location relation = Hospital), card Patient Room (venue, placeParent = Hospital)
//     Patient Room: card Doctor again, card Nurse (npc)
// Annex: a place with its own parent elsewhere, shown as a card in Hospital
const pages = {
  gate: { id: "gate", title: "Liminal Gate", type: "city", doc: doc(sec("summary", "Summary", P("A gate between worlds.")), P("Text of the gate."), card("hospital")) },
  hospital: { id: "hospital", title: "Hospital", type: "venue", placeParent: "gate", doc: doc(sec("description", "Description", P("White corridors.")), card("doctor"), card("room"), card("annex", "name")) },
  room: { id: "room", title: "Patient Room", type: "venue", placeParent: "hospital", doc: doc(P("A bed and a window."), card("doctor"), card("nurse")) },
  doctor: { id: "doctor", title: "Doctor", type: "npc", places: ["hospital"], doc: doc(sec("summary", "Summary", P("Tired.")), sec("dialog", "Dialog", bullets("\"Breathe in.\"")), P("\"Breathe out.\""), P("\"Breathe in.\""), P("He nods slowly."), P("\"Hello,\" he said.")) },
  nurse: { id: "nurse", title: "Nurse", type: "npc", doc: doc(P("Kind.")) },
  annex: { id: "annex", title: "Annex", type: "venue", placeParent: "elsewhere", doc: doc(P("Another building.")) },
  free: { id: "free", title: "Garden", type: "venue", doc: doc(P("Green.")) },
  elsewhere: { id: "elsewhere", title: "Elsewhere", type: "city", doc: doc(P("far")) },
};
const metas = () => Object.values(pages).map((p) => ({ id: p.id, title: p.title, type: p.type, placeParent: p.placeParent || null, places: p.places || [] }));
const src = { name: "T", listPages: metas, getPage: (id) => pages[id] || null, settings: () => ({}), timelineData: () => ({ timelines: [], players: [], events: [] }), getSynced: () => null };

t("quotes: whole-paragraph quotations only", () => {
  const q = (s) => QT.quoteOf(P(s));
  assert.strictEqual(q("\"Ask the wreck.\""), "Ask the wreck."); assert.strictEqual(q("„Frag das Wrack.“"), "Frag das Wrack."); assert.strictEqual(q("«Oui.»"), "Oui.");
  assert.strictEqual(q("\"Hello,\" he said."), null); assert.strictEqual(q("He said \"no\""), null); assert.strictEqual(q("\"Stop,\" he said, \"or I shoot.\""), null); assert.strictEqual(q("\"\""), null);
  assert.strictEqual(QT.quoteOf({ type: "heading", content: [txt("\"x\"")] }), null);
});
t("plan: a location card makes the place a sub-place (also its own sub-places), NPC cards put NPCs there", () => {
  const p = X.planExport(src, "gate", {});
  assert.deepStrictEqual(p.items.map((i) => i.id), ["gate", "hospital", "room", "annex", "doctor", "nurse"]);
  const it = (id) => p.items.find((i) => i.id === id);
  assert.strictEqual(it("hospital").parentId, "gate"); assert.strictEqual(it("room").parentId, "hospital"); assert.strictEqual(it("hospital").source, "location");
  assert.deepStrictEqual(it("doctor").presentIn, ["hospital", "room"]); assert.deepStrictEqual(it("nurse").presentIn, ["room"]); assert.strictEqual(it("nurse").source, "card");
});
t("a place shown as a card is a part of the page it is on, even when the Atlas puts it elsewhere (reported as a conflict)", () => {
  const p = X.planExport(src, "gate", {}); assert.strictEqual(p.items.find((i) => i.id === "annex").parentId, "hospital"); assert.strictEqual(p.conflicts.length, 1); assert.strictEqual(p.conflicts[0].own, "Elsewhere");
  assert.ok(!X.planExport(src, "gate", {}).items.some((i) => i.id === "free")); // not mentioned anywhere
});
t("options: no cards = no card places / card NPCs; no sub-places = only the page", () => {
  assert.deepStrictEqual(X.planExport(src, "gate", { cards: false }).items.map((i) => i.id), ["gate", "hospital", "room", "doctor"]);
  assert.deepStrictEqual(X.planExport(src, "gate", { subPlaces: false }).items.map((i) => i.id), ["gate"]);
});
t("package: tree, children, present here per place (Doctor in two places), warnings", () => {
  const pkg = X.buildPackage(src, "gate", {}); const E = (id) => pkg.entities.find((e) => e.id === id);
  assert.deepStrictEqual(E("gate").children, ["hospital"]); assert.deepStrictEqual(E("hospital").children, ["room", "annex"]); assert.strictEqual(E("room").parentId, "hospital"); assert.strictEqual(E("gate").parentId, null);
  assert.deepStrictEqual(E("hospital").presentHere, ["doctor"]); assert.deepStrictEqual(E("room").presentHere, ["doctor", "nurse"]); assert.deepStrictEqual(E("gate").presentHere, []);
  assert.deepStrictEqual(E("gate").presentHereDeep.sort(), ["doctor", "nurse"]);
  assert.deepStrictEqual(E("room").targets.presence.value, ["doctor", "nurse"]); assert.deepStrictEqual(pkg.groups.map((g) => [g.id, g.parentId]), [["gate", null], ["hospital", "gate"], ["room", "hospital"], ["annex", "hospital"]]);
  assert.ok(pkg.warnings.some((w) => /Annex.*card on Hospital.*Elsewhere/.test(w)));
});
t("NPC quotes: loose quotations become dialog (deduplicated against the Dialog section), narration stays page text", () => {
  const pkg = X.buildPackage(src, "gate", {}); const d = pkg.entities.find((e) => e.id === "doctor");
  assert.deepStrictEqual(d.quotes, ["\"Breathe out.\"", "\"Breathe in.\""]); assert.ok(!/Breathe out/.test(d.body.markdown)); assert.ok(/He nods slowly/.test(d.body.markdown) && /Hello/.test(d.body.markdown));
  const md = d.targets["topic:dialog"].markdown; assert.ok(/Breathe in/.test(md) && /- "Breathe out\."/.test(md)); assert.strictEqual((md.match(/Breathe in/g) || []).length, 1);
  assert.ok(pkg.entities.find((e) => e.id === "gate").quotes.length === 0);
});
t("Kurator v120 package: base as sha1, source.campaign, titled unknown keys, Notes", () => {
  const sha = KM.sha1; const work = { ...pages, mara: { id: "mara", title: "Mara", type: "npc", doc: doc(sec("notes", "Notes", P("old notes")), sec("secrets", "Secrets", P("s1"))) } };
  const s2 = { ...src, listPages: () => Object.values(work).map((p) => ({ id: p.id, title: p.title, type: p.type, placeParent: p.placeParent || null, places: p.places || [] })), getPage: (id) => work[id] || null };
  const cur = KI.planImport(s2, { format: "astratera-kurator-export", entities: [{ kuratorId: "npc_1", kodexId: "mara", kind: "npc", name: "Mara", targets: {} }] }); assert.ok(cur.ok);
  const secrets = KM.targetsOf(X.buildPackage(s2, "mara", {}).entities[0])["note:secrets"]; // what Kodex sent last time
  const pkg = { format: "astratera-kurator-export", version: 1, schema: 2, app: "kurator", source: { app: "Astratera Kurator", campaign: { id: "camp_1", name: "Silverfen" } },
    entities: [{ kuratorId: "npc_1", kodexId: "mara", kind: "npc", name: "Mara", isNew: false, targets: {
      "note:secrets": { markdown: "**Secrets**\ns1 plus more", hash: sha("**Secrets**\ns1 plus more"), base: secrets.hash },
      "topic:k_77": { markdown: "Ask about the ship.", hash: sha("Ask about the ship."), base: null, title: "The ship" },
      "beat:k_88": { markdown: "A storm hits.", hash: sha("A storm hits."), base: null, title: "Storm" } } }] };
  const plan = KI.planImport(s2, pkg); assert.strictEqual(plan.context.campaignName, "Silverfen"); assert.strictEqual(plan.context.campaignId, "camp_1");
  const rows = Object.fromEntries(plan.entities[0].rows.map((r) => [r.key, r]));
  assert.strictEqual(rows["note:secrets"].status, "update"); assert.strictEqual(rows["note:secrets"].defaultAction, "take"); // base is the sha1 Kodex sent: only Kurator changed
  assert.strictEqual(rows["topic:k_77"].status, "new"); assert.deepStrictEqual(rows["topic:k_77"].options, ["take", "both", "note", "skip"]); assert.strictEqual(rows["topic:k_77"].label, "The ship"); assert.strictEqual(rows["topic:k_77"].defaultAction, "take"); // made in Kurator: a real topic with its title (v0.28.2)
  const saved = {}; const env = { src: s2, ws: { getPage: (id) => work[id], savePage: (p) => { work[p.id] = p; saved[p.id] = p; }, snapshotPage: () => {} } };
  const r = KI.applyImport(env, pkg, {}); assert.ok(r.ok); const d = JSON.stringify(saved.mara.doc);
  assert.ok(!/From Kurator/.test(d) && /"kkey":"k_77"/.test(d) && /The ship/.test(d) && /Ask about the ship/.test(d) && /"kkey":"k_88"/.test(d) && /Storm/.test(d) && /s1 plus more/.test(d), d.slice(0, 600)); assert.strictEqual(saved.mara.external.kurator.campaignName, "Silverfen");
  // Kodex changed it afterwards, Kurator did not: nothing to take
  work.mara.doc = doc(sec("secrets", "Secrets", P("s1 edited in Kodex")));
  const plan2 = KI.planImport(s2, { ...pkg, entities: [{ ...pkg.entities[0], targets: { "note:secrets": { markdown: "**Secrets**\ns1", hash: sha("**Secrets**\ns1"), base: sha("**Secrets**\ns1") } } }] });
  assert.strictEqual(plan2.entities[0].rows[0].status, "kodex");
});
console.log(n + " passed");
