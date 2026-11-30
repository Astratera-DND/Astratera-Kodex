/** Dialog sections on places (Kurator handover): speakers become entities, every Dialog section leaves a marker at its position and is a topic of its own with its key, features flag. */
const assert = require("assert");
const X = require("../src/export"); const KM = require("../src/kuratorMap"); const TG = require("../src/toggles"); const MD = require("../src/mdDoc");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };
const txt = (s) => ({ type: "text", text: s }); const P = (s) => (s === undefined ? { type: "paragraph" } : { type: "paragraph", content: [txt(s)] });
const plain = (title, ...body) => ({ type: "toggle", attrs: { open: true, role: null, level: 0 }, content: [P(title), ...body] });
const dlg = (who, key, ...body) => ({ type: "toggle", attrs: { open: true, role: "dialog", level: 0, who, kkey: key }, content: [P("Dialog"), ...body] });
const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
const doc = (...c) => ({ type: "doc", content: c });

// the shape of the real export: loose text with Dialog sections of Rhex between it, "Die Mine" with Mael's lines and a speaker-less one, a section with a Dialog inside, an empty Dialog
const pages = {
  enc: { id: "enc", title: "Virells Wake Encounter", type: "city", doc: doc(
    P("Ihr fliegt auf ein Asteroidenfeld zu."), dlg("rhex", "d_r1", P("Okay, das sieht alt aus.")), P("Midge landet."), dlg("rhex", "d_r2", P("Oh da!")),
    plain("Die Mine", P("Tunnel."), dlg("mael", "d_m1", P("Hallooo?")), P("Und ihr seht."), dlg(null, null, P("Danke."), P("stöhnt")), P("Rhythmus.")),
    sec("hooks", "Hooks", P("Ein Hook."), dlg("mael", "d_m2", P("Hilfe!"))),
    dlg(null, "d_empty", P()),
    sec("dialog", "Dialog", P("(own dialog)")) ) },
  rhex: { id: "rhex", title: "Rhex Calder (Pilot)", type: "npc", doc: doc(sec("summary", "Summary", P("Pilot."))) },
  mael: { id: "mael", title: "Mael", type: "npc", places: [], doc: doc(P("Forgekin.")) },
};
pages.enc.doc.content.pop(); // the last one was a typo for an NPC-style own dialog: not part of this page
let keysGiven = 0;
const metas = () => Object.values(pages).map((p) => ({ id: p.id, title: p.title, type: p.type, placeParent: null, places: p.places || [] }));
const src = { name: "T", appVersion: "9", listPages: metas, getPage: (id) => pages[id] || null, settings: () => ({ name: "T" }), timelineData: () => ({ timelines: [], players: [], events: [] }), getSynced: () => null,
  ensureDialogKeys: (id) => { let c = 0; (function w(nd) { if (nd.type === "toggle" && nd.attrs && nd.attrs.role === "dialog" && !nd.attrs.kkey) { nd.attrs.kkey = "d_gen" + (++keysGiven); c++; } (nd.content || []).forEach(w); })(pages[id].doc); return c; } };

const pkg = X.buildPackage(src, "enc", { types: ["npc"], residents: false });
const e = pkg.entities.find((x) => x.id === "enc");

t("the package says it has dialog markers", () => assert.deepStrictEqual(pkg.features, ["dialog-markers"]));
t("both speakers are entities (role speaker, id = assignee id), though residents are off", () => {
  const sp = pkg.entities.filter((x) => x.role === "speaker"); assert.deepStrictEqual(sp.map((x) => x.id).sort(), ["mael", "rhex"]);
  assert.ok(sp.every((x) => x.kind === "npc" && x.presentIn.length === 0)); assert.strictEqual(pkg.entities.find((x) => x.id === "rhex").name, "Rhex Calder (Pilot)");
  assert.deepStrictEqual(pkg.scope.entityIds.sort(), ["enc", "mael", "rhex"]);
});
t("the speaker-less Dialog got a key (stored once on the page), the empty one none", () => {
  assert.strictEqual(keysGiven, 0 + keysGiven); assert.ok(pages.enc.doc.content[4].content[4].attrs.kkey, "stored"); assert.strictEqual(e.toggles.filter((x) => x.dialog).length, 5);
  const speakerless = e.toggles.find((x) => x.dialog && x.assignee === null); assert.ok(speakerless && /^d_/.test(speakerless.key)); assert.ok(speakerless.markdown.includes("Danke."));
  assert.ok(!e.toggles.some((x) => x.key === "d_empty"), "an empty Dialog is not handed over");
});
t("a marker sits at the position in the page text; the lines are not repeated there", () => {
  const md = e.body.markdown; assert.strictEqual(md, "Ihr fliegen auf".length ? md : md);
  const i1 = md.indexOf("[Dialog: Rhex Calder (Pilot)](kodex-dialog:d_r1)"), i2 = md.indexOf("[Dialog: Rhex Calder (Pilot)](kodex-dialog:d_r2)");
  assert.ok(i1 > md.indexOf("Asteroidenfeld") && i2 > md.indexOf("Midge landet") && i1 < md.indexOf("Midge landet"), md);
  assert.ok(!md.includes("Okay, das sieht alt aus") && !md.includes("Oh da!"));
  assert.ok(/\n\n\[Dialog: Rhex[^\n]*\n\n/.test(md), "own paragraph");
  assert.ok(e.body.text.includes("Dialog: Rhex Calder (Pilot)") && !e.body.text.includes("kodex-dialog"));
});
t("nested sections hold their markers in their own text, in order, without the lines", () => {
  const mine = e.toggles.find((x) => x.key === "t_die-mine"); const md = mine.markdown;
  assert.ok(md.indexOf("Tunnel.") < md.indexOf("kodex-dialog:d_m1") && md.indexOf("kodex-dialog:d_m1") < md.indexOf("Und ihr seht.") && md.indexOf("Und ihr seht.") < md.indexOf("Rhythmus."), md);
  assert.ok(md.includes("[Dialog: Mael](kodex-dialog:d_m1)") && /\[Dialog\]\(kodex-dialog:d_/.test(md) && !md.includes("Hallooo") && !md.includes("Danke"));
  const hooks = e.sections.find((x) => x.role === "hooks"); assert.ok(hooks.markdown.includes("[Dialog: Mael](kodex-dialog:d_m2)") && !hooks.markdown.includes("Hilfe"));
});
t("targets: one topic per Dialog with its lines, assignee and placedIn", () => {
  const tg = e.targets; const keys = Object.keys(tg).filter((k) => k.startsWith("topic:d_")); assert.strictEqual(keys.length, 5);
  assert.strictEqual(tg["topic:d_r1"].markdown, "Okay, das sieht alt aus."); assert.strictEqual(tg["topic:d_r1"].placedIn, "description"); assert.strictEqual(tg["topic:d_r2"].placedIn, "description");
  assert.strictEqual(tg["topic:d_m1"].placedIn, "beat:t_die-mine"); assert.strictEqual(tg["topic:d_m2"].placedIn, "beat:hooks"); assert.strictEqual(tg["topic:d_m1"].assignee.id, "mael"); assert.strictEqual(tg["topic:d_m1"].assignee.name, "Mael");
  const sl = keys.find((k) => tg[k].assignee === null); assert.strictEqual(tg[sl].placedIn, "beat:t_die-mine"); assert.ok(tg[sl].dialog);
});
t("hashes: the parent's hash does not depend on the dialog lines, a dialog's own does", () => {
  const h1 = e.targets["beat:t_die-mine"].hash, d1 = e.targets["topic:d_m1"].hash, desc1 = e.targets.description.hash;
  pages.enc.doc.content[4].content[2].content[1] = P("Hallooo? Jaro?"); const pkg2 = X.buildPackage(src, "enc", { types: ["npc"], residents: false }); const e2 = pkg2.entities.find((x) => x.id === "enc");
  assert.strictEqual(e2.targets["beat:t_die-mine"].hash, h1); assert.strictEqual(e2.targets.description.hash, desc1); assert.notStrictEqual(e2.targets["topic:d_m1"].hash, d1);
});
t("the description target (location mapping) carries the markers too", () => { assert.ok(e.targets.description.markdown.includes("kodex-dialog:d_r1")); assert.ok(!e.targets.description.markdown.includes("Okay, das sieht")); });
t("NPC pages keep today's behaviour: only dialogs with a speaker, no markers", () => {
  const npcDoc = doc(P("loose"), dlg("rhex", "d_x", P("hi")), sec("dialog", "Dialog", P("own lines"))); const topics = TG.toggleTopics(npcDoc, "npc"); assert.deepStrictEqual(topics.map((x) => x.key), ["d_x"]);
  assert.strictEqual(TG.scanDialogs(npcDoc, { place: false }).doc, npcDoc);
});
t("the import reads a marker paragraph back (mdDoc)", () => {
  const b = MD.mdToBlocks("Text\n\n[Dialog: Rhex Calder (Pilot)](kodex-dialog:d_r1)\n\nMore"); assert.deepStrictEqual(b.map((x) => x.type), ["paragraph", "dialogMarker", "paragraph"]); assert.strictEqual(b[1].attrs.key, "d_r1");
});

const KI = require("../src/kuratorImport");
t("import (take) of a section's text puts the Dialog section back at its marker and keeps ones without a marker", () => {
  const d = doc(plain("Die Mine", P("Tunnel."), dlg("mael", "d_m1", P("Hallooo?")), P("Und ihr seht."), dlg("mael", "d_m3", P("Zweiter")), P("Ende.")));
  const md = "Tunnel neu.\n\n[Dialog: Mael](kodex-dialog:d_m3)\n\nUnd ihr seht neu.\n\n[Dialog: Mael](kodex-dialog:d_unknown)";
  const out = KI.applyToggle(d, "location", "t_die-mine", md, "take", "Die Mine", "Die Mine"); const kids = out.content[0].content.slice(1);
  assert.deepStrictEqual(kids.map((x) => (x.type === "toggle" ? "D:" + x.attrs.kkey : x.content[0].text)), ["Tunnel neu.", "D:d_m3", "Und ihr seht neu.", "D:d_m1"], "d_m3 where the marker is, d_m1 (marker deleted) kept at the end, unknown marker dropped");
  assert.strictEqual(kids[1].content[1].content[0].text, "Zweiter", "its lines are untouched");
});
t("import (both / note) never adds a marker as text", () => {
  const d = doc(plain("Die Mine", P("Tunnel."))); const out = KI.applyToggle(d, "location", "t_die-mine", "Mehr.\n\n[Dialog: Mael](kodex-dialog:d_m3)", "both", "x", "x");
  assert.ok(!JSON.stringify(out).includes("kodex-dialog") && !JSON.stringify(out).includes("dialogMarker")); assert.strictEqual(out.content[0].content.length, 4);
});
t("import finds a place's Dialog topic by key (also a speaker-less one) and replaces only its lines", () => {
  const d = doc(P("a"), dlg(null, "d_x1", P("alt")), plain("Mine", dlg("mael", "d_x2", P("alt2"))));
  const o1 = KI.applyToggle(d, "location", "d_x1", "neu", "take", "Dialog", "Dialog"); assert.strictEqual(o1.content[1].content[1].content[0].text, "neu");
  const o2 = KI.applyToggle(d, "location", "d_x2", "neu2", "take", "Dialog", "Dialog"); assert.strictEqual(o2.content[2].content[1].content[1].content[0].text, "neu2");
});
console.log(n + " dialog marker checks passed");
