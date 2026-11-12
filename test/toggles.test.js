/** Unit tests: toggle lists (toggles without a role) -> dialogue topics on NPCs, sections (beats) on locations; round trip through the Kurator import. */
const assert = require("assert");
const X = require("../src/export"); const KI = require("../src/kuratorImport"); const KM = require("../src/kuratorMap"); const TG = require("../src/toggles");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const txt = (s) => ({ type: "text", text: s }); const P = (...c) => ({ type: "paragraph", content: c.map((x) => (typeof x === "string" ? txt(x) : x)) });
const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
const tog = (title, ...body) => ({ type: "toggle", attrs: { open: true, level: 0 }, content: [P(title), ...body] }); const doc = (...c) => ({ type: "doc", content: c });
const bullets = (...l) => ({ type: "bulletList", content: l.map((x) => ({ type: "listItem", content: [P(x)] })) });
const pages = {
  town: { id: "town", title: "Dura", type: "city", doc: doc(sec("summary", "Summary", P("Port.")), sec("description", "Description", P("Grey.")), tog("The cellar", P("Wet stairs."), bullets("a rat")), tog("The cellar", P("Second cellar.")), tog("Empty one"), P("Loose text.")) },
  mara: { id: "mara", title: "Mara", type: "npc", places: ["town"], doc: doc(sec("summary", "Summary", P("Harbour master.")), sec("dialog", "Dialog", bullets("\"Hello.\""), tog("Ask about the wreck", P("She goes quiet."), bullets("\"Not that.\""))), tog("Ask about her past", P("She laughs.")), tog("Über die Brücke", P("Nebel.")), P("Loose note.")) },
};
const src = { name: "T", listPages: () => Object.values(pages).map((p) => ({ id: p.id, title: p.title, type: p.type, placeParent: null, places: p.places || [] })), getPage: (id) => pages[id] || null, settings: () => ({}), timelineData: () => ({ timelines: [], players: [], events: [] }), getSynced: () => null };
const pkg = X.buildPackage(src, "town", {}); const E = (id) => pkg.entities.find((e) => e.id === id);

t("keys: stable, ASCII, doubles numbered, only toggles without a role (NPC also inside Dialog)", () => {
  assert.deepStrictEqual(TG.toggleTopics(pages.town.doc, "location").map((x) => x.key), ["t_the-cellar", "t_the-cellar-2", "t_empty-one"]);
  assert.deepStrictEqual(TG.toggleTopics(pages.mara.doc, "npc").map((x) => [x.key, x.container]), [["t_ask-about-the-wreck", "dialog"], ["t_ask-about-her-past", "page"], ["t_uber-die-brucke", "page"]]);
  assert.deepStrictEqual(TG.toggleTopics(pages.mara.doc, "item"), []);
});
t("location: each toggle is a beat with its title, not part of the description", () => {
  const tg = E("town").targets; assert.ok(tg["beat:t_the-cellar"] && tg["beat:t_the-cellar-2"]); assert.strictEqual(tg["beat:t_the-cellar"].title, "The cellar"); assert.strictEqual(tg["beat:t_the-cellar"].toggle, true);
  assert.ok(/Wet stairs/.test(tg["beat:t_the-cellar"].markdown) && /a rat/.test(tg["beat:t_the-cellar"].markdown)); assert.ok(!tg["beat:t_empty-one"]); // an empty toggle says nothing
  assert.ok(!/cellar/i.test(tg.description.markdown) && /Loose text/.test(tg.description.markdown));
});
t("NPC: toggles are dialogue topics (also the ones inside the Dialog section); topic:dialog keeps the rest", () => {
  const tg = E("mara").targets; assert.deepStrictEqual(Object.keys(tg).filter((k) => k.startsWith("topic:")).sort(), ["topic:dialog", "topic:t_ask-about-her-past", "topic:t_ask-about-the-wreck", "topic:t_uber-die-brucke"]);
  assert.ok(/Hello/.test(tg["topic:dialog"].markdown) && !/wreck|quiet/i.test(tg["topic:dialog"].markdown)); assert.ok(/goes quiet/.test(tg["topic:t_ask-about-the-wreck"].markdown) && /Not that/.test(tg["topic:t_ask-about-the-wreck"].markdown));
  assert.strictEqual(tg["topic:t_uber-die-brucke"].title, "Über die Brücke"); assert.ok(!/past|laughs|Nebel/.test((tg["note:body"] || { markdown: "" }).markdown) && /Loose note/.test(tg["note:body"].markdown));
});
t("review: a toggle target is a known slot (take / both / skip), a Kurator edit replaces only that toggle", () => {
  const sha = KM.sha1; const last = E("mara").targets["topic:t_ask-about-her-past"];
  const incoming = { format: "astratera-kurator-export", entities: [{ kuratorId: "npc_1", kodexId: "mara", kind: "npc", name: "Mara", targets: { "topic:t_ask-about-her-past": { markdown: "She laughs, then cries.", hash: sha("She laughs, then cries."), base: last.hash, title: "Ask about her past" } } }] };
  const plan = KI.planImport(src, incoming); const row = plan.entities[0].rows[0]; assert.strictEqual(row.status, "update"); assert.deepStrictEqual(row.options, ["take", "both", "note", "skip"]); assert.strictEqual(row.defaultAction, "take");
  const saved = {}; const work = JSON.parse(JSON.stringify(pages)); const s2 = { ...src, getPage: (id) => work[id] || null };
  const r = KI.applyImport({ src: s2, ws: { getPage: (id) => work[id], savePage: (p) => { work[p.id] = p; saved[p.id] = p; }, snapshotPage: () => {} } }, incoming, {}); assert.ok(r.ok);
  const d = saved.mara.doc; const past = d.content.find((x) => x.type === "toggle" && !x.attrs.role && /past/.test(JSON.stringify(x))); assert.ok(/then cries/.test(JSON.stringify(past)) && !/She laughs\.\"/.test(JSON.stringify(past)));
  assert.ok(/Ask about the wreck/.test(JSON.stringify(d)) && /Über die Brücke/.test(JSON.stringify(d))); assert.strictEqual(d.content.filter((x) => x.type === "toggle").length, 4); // nothing added, nothing lost
  // a toggle that no longer exists arrives as a note; a topic created in Kurator (k_…) becomes a real topic (v0.28.2)
  const odd = KI.planImport(src, { format: "astratera-kurator-export", entities: [{ kuratorId: "npc_1", kodexId: "mara", kind: "npc", name: "Mara", targets: { "topic:k_9": { markdown: "x", title: "New topic" }, "topic:t_gone": { markdown: "y", title: "Gone" } } }] });
  const oddRows = Object.fromEntries(odd.entities[0].rows.map((x) => [x.key, x]));
  assert.ok(oddRows["topic:t_gone"].status === "new" && oddRows["topic:t_gone"].defaultAction === "note" && oddRows["topic:t_gone"].options.join() === "note,skip");
  assert.ok(oddRows["topic:k_9"].status === "new" && oddRows["topic:k_9"].toggle && oddRows["topic:k_9"].defaultAction === "take");
});
console.log(n + " passed");
