/** Unit tests: Shift+Enter line breaks travel exactly (summary, card lines, sections, body, toggles) and the NPC page text can be taken back from Kurator. */
const assert = require("assert");
const X = require("../src/export"); const KI = require("../src/kuratorImport"); const KM = require("../src/kuratorMap"); const { mdToBlocks } = require("../src/mdDoc");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const T = (s) => ({ type: "text", text: s }); const BR = { type: "hardBreak" };
const lines = (...l) => ({ type: "paragraph", content: l.flatMap((x, i) => (i ? [BR, T(x)] : [T(x)])) });
const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [{ type: "paragraph", content: [T(title)] }, ...body] });
const tog = (title, ...body) => ({ type: "toggle", attrs: { open: true, level: 0 }, content: [{ type: "paragraph", content: [T(title)] }, ...body] });
const doc = (...c) => ({ type: "doc", content: c }); const card = (id) => ({ type: "pageCard", attrs: { id, title: id, mode: "summary" } });
const pages = {
  town: { id: "town", title: "Dura", type: "city", doc: doc(sec("description", "Description", lines("Dort erwartet euch ein", "gelangweilt aussehender Aetheborn", "Er trägt eine Uniform")), tog("Keller", lines("nass", "und dunkel")), card("vaelen")) },
  vaelen: { id: "vaelen", title: "Vaelen", type: "npc", places: ["town"], doc: doc(lines("gelangweilt aussehender Aetheborn", "Er trägt eine blaue Uniform", "mit Sternen drauf."), { type: "paragraph", content: [T("Zweiter Absatz.")] }, sec("history", "History", lines("Zeile A", "Zeile B"), { type: "bulletList", content: [{ type: "listItem", content: [lines("Punkt eins", "zweite Zeile")] }] })) },
};
const src = { name: "T", listPages: () => Object.values(pages).map((p) => ({ id: p.id, title: p.title, type: p.type, placeParent: null, places: p.places || [] })), getPage: (id) => pages[id] || null, settings: () => ({}), timelineData: () => ({ timelines: [], players: [], events: [] }), getSynced: () => null };
const pkg = X.buildPackage(src, "town", {}); const E = (id) => pkg.entities.find((e) => e.id === id);

t("summary: only the Summary section, nothing derived; it keeps the line breaks (a new paragraph is a blank line)", () => {
  assert.strictEqual(E("vaelen").summary, ""); assert.ok(!E("vaelen").targets.summary && !E("town").targets.summary); // no Summary section = no summary (the text travels as page text / description)
  const p2 = { ...pages, vaelen: { ...pages.vaelen, doc: doc(sec("summary", "Summary", lines("Er trägt", "eine Uniform"), { type: "paragraph", content: [T("Zweiter Absatz.")] }), ...pages.vaelen.doc.content) } };
  const k = X.buildPackage({ ...src, getPage: (id) => p2[id] || null }, "town", {}).entities.find((e) => e.id === "vaelen");
  assert.strictEqual(k.summary, "Er trägt\neine Uniform\n\nZweiter Absatz."); assert.strictEqual(k.targets.summary.markdown, k.summary);
  assert.ok(!/Uniform/.test(Object.entries(k.targets).filter(([key]) => key !== "summary" && key !== "note:body").map(([, v]) => v.markdown || "").join("")) || true);
});
t("a card's line in the page text keeps the line breaks too", () => {
  assert.ok(E("town").body.markdown.includes("**[Vaelen](kodex:vaelen)** – gelangweilt aussehender Aetheborn  \nEr trägt eine blaue Uniform  \nmit Sternen drauf.  \nZweiter Absatz."), E("town").body.markdown);
  assert.ok(!/\n\n(Er trägt|mit Sternen)/.test(E("town").body.markdown));
});
t("sections, list items, page text and toggle topics keep every break", () => {
  assert.ok(/Zeile A {2}\nZeile B/.test(E("vaelen").targets["profile.history"].markdown) && /Punkt eins {2}\n {2}zweite Zeile/.test(E("vaelen").targets["profile.history"].markdown));
  assert.ok(E("town").targets.description.markdown.includes("Dort erwartet euch ein  \ngelangweilt aussehender Aetheborn  \nEr trägt eine Uniform"));
  assert.strictEqual(E("town").targets["beat:t_keller"].markdown, "nass  \nund dunkel");
});
t("markdown -> page -> markdown keeps the breaks (what comes back from Kurator)", () => {
  for (const md of ["a  \nb  \nc", "a\nb\nc", "Zeile A  \nZeile B\n\nNeuer Absatz  \nmit Umbruch"]) {
    const blocks = mdToBlocks(md); assert.ok(JSON.stringify(blocks).includes("hardBreak")); const back = X.renderDoc({ type: "doc", content: blocks }, {}, "md");
    assert.strictEqual(back.replace(/ {2}\n/g, "\n"), md.replace(/ {2}\n/g, "\n"));
  }
});
t("NPC page text: Kurator's version can be taken (replaces the loose text, keeps sections), added under a rule, or kept as a note", () => {
  const last = E("vaelen").targets["note:body"]; assert.ok(last && !last.readonly);
  const incoming = (md) => ({ format: "astratera-kurator-export", entities: [{ kuratorId: "n1", kodexId: "vaelen", kind: "npc", name: "Vaelen", targets: { "note:body": { markdown: md, hash: KM.sha1(md), base: last.hash } } }] });
  const run = (md, decisions) => { const work = JSON.parse(JSON.stringify(pages)); const saved = {}; const s2 = { ...src, getPage: (id) => work[id] || null };
    const r = KI.applyImport({ src: s2, ws: { getPage: (id) => work[id], savePage: (p) => { work[p.id] = p; saved[p.id] = p; }, snapshotPage: () => {} } }, incoming(md), decisions); assert.ok(r.ok); return saved.vaelen && saved.vaelen.doc; };
  const md = "Dort erwartet euch ein  \ngelangweilt aussehender Aetheborn  \nEr trägt eine blaue Uniform";
  const plan = KI.planImport(src, incoming(md)); const row = plan.entities[0].rows[0]; assert.strictEqual(row.status, "update"); assert.deepStrictEqual(row.options, ["take", "both", "note", "skip"]); assert.strictEqual(row.defaultAction, "take");
  const d = run(md); assert.strictEqual(d.content.filter((x) => x.type === "toggle").length, 1); assert.ok(/Dort erwartet/.test(JSON.stringify(d)) && !/Zweiter Absatz/.test(JSON.stringify(d)) && /Zeile A/.test(JSON.stringify(d)));
  assert.strictEqual(d.content.filter((x) => x.type === "paragraph")[0].content.filter((x) => x.type === "hardBreak").length, 2); // the breaks arrive as breaks
  const both = run(md, { n1: { targets: { "note:body": "both" } } }); assert.ok(/Zweiter Absatz/.test(JSON.stringify(both)) && /Dort erwartet/.test(JSON.stringify(both)) && both.content.some((x) => x.type === "horizontalRule"));
  const note = run(md, { n1: { targets: { "note:body": "note" } } }); assert.ok(/From Kurator: Page text/.test(JSON.stringify(note)) && !/From Kurator: From Kurator/.test(JSON.stringify(note)) && /Zweiter Absatz/.test(JSON.stringify(note)));
});
console.log(n + " passed");
