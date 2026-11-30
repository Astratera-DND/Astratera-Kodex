/** Kurator -> Kodex: markdown conversion, target mapping, three-way plan, apply (take / both / note / new pages), idempotence. */
const assert = require("assert");
const { mdToBlocks } = require("../src/mdDoc"); const { renderDoc, buildPackage } = require("../src/export"); const KM = require("../src/kuratorMap"); const KI = require("../src/kuratorImport"); const S = require("../src/statblock");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.stack); process.exitCode = 1; } };
const txt = (s, marks) => ({ type: "text", text: s, ...(marks ? { marks: marks.map((m) => ({ type: m })) } : {}) });
const P = (...c) => ({ type: "paragraph", content: c.map((x) => (typeof x === "string" ? txt(x) : x)) });
const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
const doc = (...c) => ({ type: "doc", content: c });
const md = (d) => renderDoc(d, {}, "md");
function textOf0(n) { return n.content[0].content.map((x) => x.text).join(""); }

t("markdown -> blocks -> markdown is stable for the supported subset", () => {
  const src = "**Personality**  \nCalm, *very* calm.\n\n- one\n  - nested [Joss](kodex:j1)\n- two\n\n1. a\n2. b\n\n> DM: careful\n\n## Head\n\n~~gone~~ and `code` and [site](https://x.y)";
  assert.strictEqual(md({ type: "doc", content: mdToBlocks(src) }), src); assert.deepStrictEqual(mdToBlocks(""), []); assert.deepStrictEqual(mdToBlocks("  \n\n"), []);
  const m = mdToBlocks("see [Mara](kodex:abc)")[0].content[1]; assert.deepStrictEqual(m, { type: "pageMention", attrs: { id: "abc", label: "Mara" } });
  assert.strictEqual(md({ type: "doc", content: mdToBlocks("a \\* b 2*3") }), "a \\* b 2\\*3");
});

// in-memory workspace
function makeWs(pages) {
  const store = JSON.parse(JSON.stringify(pages)); const snaps = [];
  const ws = { store, snaps, getPage: (id) => (store[id] ? JSON.parse(JSON.stringify(store[id])) : null), savePage: (p) => { store[p.id] = JSON.parse(JSON.stringify(p)); return p; }, snapshotPage: (id) => snaps.push(id) };
  const metas = () => Object.values(store).map((p) => ({ id: p.id, title: p.title, type: p.type, kind: p.kind || "page", placeParent: p.placeParent || null, places: (p.relations || []).filter((r) => r.name === "Location").map((r) => r.id) }));
  const src = { name: "T", appVersion: "1", listPages: metas, getPage: ws.getPage, settings: () => ({}), timelineData: () => ({ timelines: [], events: [], players: [] }), getSynced: () => null };
  return { ws, src };
}
const stat = { name: "Mara", cr: "2", ac: 14, hp: 30, abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 12, cha: 16 }, skills: "Stealth +6", actions: [{ name: "Pistol", text: "+4" }] };
const pages = {
  heart: { id: "heart", kind: "page", type: "city", title: "Hearthhold", doc: doc(sec("summary", "Summary", P("A port.")), sec("description", "Description", P("Salt and rust.")), sec("atmosphere", "Atmosphere", P("Foggy.")), sec("rumours", "Rumours", P("Ghost ship.")), sec("secrets", "Secrets", P("Cult."))) },
  plain: { id: "plain", kind: "page", type: "district", title: "Quiet Row", placeParent: "heart", doc: doc(sec("description", "Description", P("Quiet.")), sec("history", "History", P("Old."))) },
  mara: { id: "mara", kind: "page", type: "npc", title: "Mara Voss", relations: [{ name: "Location", id: "heart", title: "Hearthhold" }], doc: doc(sec("appearance", "Appearance", P("Tall.")), sec("history", "Geschichte", P("Born here.")), sec("dialog", "Dialog", P("Hello.")), sec("secrets", "Secrets", P("Smuggler.")), P("Loose text."), { type: "statBlock", attrs: { data: stat } }) },
};

t("targets: the mapping table (npc)", () => {
  const { src } = makeWs(pages); const e = buildPackage(src, "mara", {}).entities[0]; const tg = e.targets;
  assert.deepStrictEqual(Object.keys(tg).sort(), ["note:body", "note:secrets", "profile.appearance", "profile.history", "statblock", "topic:dialog"].sort()); /* no Summary section = no summary target: nothing is derived */
  assert.strictEqual(tg["note:secrets"].markdown, "**Secrets**\nSmuggler."); assert.strictEqual(tg["profile.history"].markdown, "Born here."); assert.strictEqual(tg["profile.history"].hash, KM.sha1("Born here."));
  assert.ok(tg["note:body"] && !tg["note:body"].readonly); /* the page text can be taken back (v0.14.2) */ assert.ok(tg.statblock.value && tg.statblock.value.skills.Stealth === 2);
});
t("targets: a location folds body + atmosphere into the description, rumours become a beat", () => {
  const { src } = makeWs(pages); const e = buildPackage(src, "heart", { subPlaces: false, residents: false }).entities[0]; const tg = e.targets;
  assert.strictEqual(tg.description.markdown, "Salt and rust.\n\n**Atmosphere**\nFoggy."); assert.strictEqual(tg.description.combined, true); assert.ok(tg["beat:rumours"] && tg["note:secrets"]);
  const q = buildPackage(src, "plain", {}).entities[0].targets; assert.strictEqual(q.description.markdown, "Quiet."); assert.ok(!q.description.combined);
  assert.deepStrictEqual(KM.roleOfKey("description@cp_1"), "description"); assert.strictEqual(KM.roleOfKey("note:body"), null); assert.strictEqual(KM.roleOfKey("profile.race"), null); assert.strictEqual(KM.roleOfKey("topic:dialog"), "dialog");
});

const base = (src, id, key) => buildPackage(src, id, { subPlaces: false, residents: false }).entities[0].targets[key];
const pkgOf = (...entities) => ({ format: "astratera-kurator-export", app: "kurator", context: { campaignId: "camp_1", campaignName: "Silverfen" }, entities });

t("plan: only Kurator changed = update (default take); unchanged Kurator = nothing; both changed = conflict", () => {
  const { src, ws } = makeWs(pages);
  const hb = base(src, "mara", "profile.history").hash, sb = base(src, "mara", "note:secrets").hash;
  ws.store.mara.doc.content[3].content[1] = P("Kodex edited secrets"); // Kodex changed the secrets after the export
  const plan = KI.planImport(src, pkgOf({ kuratorId: "npc_1", kodexId: "mara", kind: "npc", name: "Mara Voss", targets: { "profile.history": { markdown: "Born in Kurator", baseHash: hb }, "note:secrets": { markdown: "**Secrets**\nKurator secrets", baseHash: sb }, "profile.appearance": { markdown: "Tall.", baseHash: KM.sha1("x") } } }));
  const rows = Object.fromEntries(plan.entities[0].rows.map((r) => [r.key, r]));
  assert.strictEqual(rows["profile.history"].status, "update"); assert.strictEqual(rows["profile.history"].defaultAction, "take");
  assert.strictEqual(rows["note:secrets"].status, "conflict"); assert.strictEqual(rows["note:secrets"].defaultAction, "skip"); assert.deepStrictEqual(rows["note:secrets"].options, ["take", "both", "note", "skip"]);
  assert.strictEqual(rows["profile.appearance"].status, "same"); assert.strictEqual(plan.entities[0].link.match, "id"); assert.strictEqual(plan.counts.update, 1);
});
t("plan: Kodex-only change, no base on an existing target = conflict, missing target = new, read-only rows", () => {
  const { src } = makeWs(pages); const hb = base(src, "mara", "profile.history").hash;
  const rows = Object.fromEntries(KI.planImport(src, pkgOf({ kuratorId: "n", kodexId: "mara", kind: "npc", name: "Mara Voss", targets: { "profile.history": { markdown: "Born here.", baseHash: KM.sha1("older") }, "note:hooks": { markdown: "**Hooks**\nNew", baseHash: null }, "topic:dialog": { markdown: "Changed" }, "profile.race": { markdown: "Human" }, "presence@cp_1": { value: ["a"] } } })).entities[0].rows.map((r) => [r.key, r]));
  assert.strictEqual(rows["profile.history"].status, "same"); assert.strictEqual(rows["note:hooks"].status, "new"); assert.strictEqual(rows["topic:dialog"].status, "conflict"); assert.ok(rows["topic:dialog"].nobase);
  assert.strictEqual(rows["profile.race"].status, "readonly"); assert.strictEqual(rows["presence@cp_1"].status, "readonly"); assert.deepStrictEqual(rows["profile.race"].options, []);
  assert.strictEqual(KI.planImport(src, pkgOf({ kuratorId: "n", kodexId: "mara", kind: "npc", name: "x", targets: { "profile.history": { markdown: "Born here.", baseHash: hb } } })).entities[0].rows[0].status, "same");
  const kodexSide = KI.planImport(src, pkgOf({ kuratorId: "n", kodexId: "mara", kind: "npc", name: "x", targets: { "profile.history": { markdown: "Older", baseHash: KM.sha1("Older") } } })).entities[0].rows[0]; assert.strictEqual(kodexSide.status, "kodex");
});
t("apply: take replaces the section text and keeps its title; the stat block is replaced; the page is backed up first; hashes come back", () => {
  const { src, ws } = makeWs(pages); const hb = base(src, "mara", "profile.history").hash; const sbv = base(src, "mara", "statblock");
  const newSb = S.toKurator(S.normalize({ ...stat, hp: 99 }));
  const r = KI.applyImport({ src, ws }, pkgOf({ kuratorId: "npc_1", kodexId: "mara", kind: "npc", name: "Mara Voss", targets: { "profile.history": { markdown: "New **history**\n\n- a\n- b", baseHash: hb }, statblock: { value: newSb, baseHash: sbv.hash } } }));
  assert.strictEqual(r.updated, 1); assert.deepStrictEqual(ws.snaps, ["mara"]);
  const d = ws.store.mara.doc; const h = d.content.find((x) => x.attrs && x.attrs.role === "history"); assert.strictEqual(textOf0(h), "Geschichte"); assert.strictEqual(md({ type: "doc", content: h.content.slice(1) }), "New **history**\n\n- a\n- b");
  assert.strictEqual(S.findStatBlocks(d)[0].hp, 99); assert.strictEqual(S.findStatBlocks(d).length, 1);
  assert.strictEqual(ws.store.mara.external.kurator.id, "npc_1"); assert.strictEqual(ws.store.mara.external.kurator.campaignName, "Silverfen");
  assert.strictEqual(r.entities[0].targets["profile.history"].hash, KM.sha1("New **history**\n\n- a\n- b"));
});
t("apply: idempotent – importing the same package again changes nothing", () => {
  const { src, ws } = makeWs(pages); const hb = base(src, "mara", "profile.history").hash; const p = pkgOf({ kuratorId: "npc_1", kodexId: "mara", kind: "npc", name: "Mara Voss", targets: { "profile.history": { markdown: "New", baseHash: hb } } });
  KI.applyImport({ src, ws }, p); const again = KI.planImport(src, p); assert.strictEqual(again.entities[0].rows[0].status, "same"); const before = JSON.stringify(ws.store.mara.doc); KI.applyImport({ src, ws }, p); assert.strictEqual(JSON.stringify(ws.store.mara.doc), before);
});
t("apply: conflict needs a choice; both appends under a rule; note makes a Notes section", () => {
  const { src, ws } = makeWs(pages); const sb = base(src, "mara", "note:secrets").hash; ws.store.mara.doc.content[3].content[1] = P("Kodex secrets");
  const p = pkgOf({ kuratorId: "n", kodexId: "mara", kind: "npc", name: "Mara Voss", targets: { "note:secrets": { markdown: "**Secrets**\nKurator secrets", baseHash: sb } } });
  KI.applyImport({ src, ws }, p); assert.strictEqual(md({ type: "doc", content: ws.store.mara.doc.content[3].content.slice(1) }), "Kodex secrets"); // no decision, nothing happens
  KI.applyImport({ src, ws }, p, { n: { targets: { "note:secrets": "both" } } }); const s2 = ws.store.mara.doc.content[3].content; assert.strictEqual(md({ type: "doc", content: s2.slice(1) }), "Kodex secrets\n\n---\n\nKurator secrets");
  KI.applyImport({ src, ws }, p, { n: { targets: { "note:secrets": "note" } } }); const notes = ws.store.mara.doc.content.find((x) => x.attrs && x.attrs.role === "notes"); assert.strictEqual(textOf0(notes), "From Kurator: Secrets");
  KI.applyImport({ src, ws }, p, { n: { targets: { "note:secrets": "take" } } }); assert.strictEqual(md({ type: "doc", content: ws.store.mara.doc.content[3].content.slice(1) }), "Kurator secrets");
});
t("apply: a combined location description can only be appended or noted, never replaced", () => {
  const { src, ws } = makeWs(pages); const row = KI.planImport(src, pkgOf({ kuratorId: "l", kodexId: "heart", kind: "location", name: "Hearthhold", targets: { "description@cp_1": { markdown: "x", baseHash: KM.sha1("older") } } })).entities[0].rows[0];
  assert.strictEqual(row.combined, true); assert.deepStrictEqual(row.options, ["both", "note", "skip"]);
  KI.applyImport({ src, ws }, pkgOf({ kuratorId: "l", kodexId: "heart", kind: "location", name: "Hearthhold", targets: { "description@cp_1": { markdown: "x", baseHash: KM.sha1("older") } } }), { l: { targets: { "description@cp_1": "take" } } });
  assert.strictEqual(md({ type: "doc", content: ws.store.heart.doc.content[1].content.slice(1) }), "Salt and rust."); // "take" was refused
});
t("new entity: a page is created with sections, title from the bold line, stat block, link stored; name match is offered", () => {
  const { src, ws } = makeWs(pages); let k = 0;
  const p = pkgOf({ kuratorId: "npc_new", kodexId: null, kind: "npc", name: "Grey man", summary: "Former engineer.", profile: { appearance: "Tall, grey coat.", history: "Signal corps." }, statblock: S.toKurator(S.normalize({ name: "x", cr: "1", hp: 20 })), targets: { "note:hooks": { markdown: "**Hooks**\nHe knows the wreck." }, "topic:wreck": { markdown: "**If asked about the wreck**\nSacred ground." } } },
    { kuratorId: "npc_m", kodexId: null, kind: "npc", name: "mara voss", targets: { "profile.history": { markdown: "Name-matched" } } });
  const plan = KI.planImport(src, p); assert.strictEqual(plan.entities[0].link.pageId, null); assert.strictEqual(plan.entities[1].link.match, "name"); assert.strictEqual(plan.entities[1].link.pageId, "mara"); assert.strictEqual(plan.counts.newEntities, 1);
  const r = KI.applyImport({ src, ws }, p, { npc_m: { link: "skip" } }, { newId: () => "new" + ++k }); assert.strictEqual(r.created, 1); const pg = ws.store.new1;
  assert.strictEqual(pg.title, "Grey man"); assert.strictEqual(pg.type, "npc"); assert.strictEqual(pg.external.kurator.id, "npc_new");
  const roles = pg.doc.content.filter((x) => x.attrs && x.attrs.role).map((x) => [x.attrs.role, textOf0(x)]); assert.deepStrictEqual(roles.map((x) => x[0]).sort(), ["appearance", "history", "hooks", "stats", "summary", "notes"].sort());
  assert.strictEqual(roles.find((x) => x[0] === "hooks")[1], "Hooks"); assert.strictEqual(roles.find((x) => x[0] === "notes")[1], "From Kurator: If asked about the wreck"); assert.strictEqual(S.findStatBlocks(pg.doc)[0].hp, 20); assert.strictEqual(S.findStatBlocks(pg.doc)[0].name, "Grey man");
  assert.deepStrictEqual(r.entities[0].targets["note:hooks"], { hash: KM.sha1("**Hooks**\nHe knows the wreck.") });
});
t("package validation", () => { assert.strictEqual(KI.planImport(src0(), { format: "x" }).ok, false); assert.strictEqual(KI.planImport(src0(), null).ok, false); assert.strictEqual(KI.planImport(src0(), { format: "astratera-kurator-export" }).ok, false); assert.strictEqual(KI.planImport(src0(), pkgOf({ name: "no id" })).entities.length, 0); });
t("k_ topics from Kurator: titled, a real toggle inside Dialog (not a note), the key sticks so the next send updates it", () => {
  const { src, ws } = makeWs(pages); const key = "topic:k_mod_muoc4yodpvfpgvj";
  const p1 = pkgOf({ kuratorId: "n", kodexId: "mara", kind: "npc", name: "Mara Voss", targets: { [key]: { markdown: "Ask about the **wreck**.", title: "The wreck" } } });
  const row = KI.planImport(src, p1).entities[0].rows[0]; assert.strictEqual(row.label, "The wreck"); assert.strictEqual(row.status, "new"); assert.ok(row.options.includes("take")); assert.strictEqual(row.defaultAction, "take");
  KI.applyImport({ src, ws }, p1); const d = ws.store.mara.doc; const dialog = d.content.find((n) => n.attrs && n.attrs.role === "dialog"); const tg = dialog.content.find((n) => n.type === "toggle" && n.attrs.kkey);
  assert.ok(tg, "a toggle with the key inside the Dialog section"); assert.strictEqual(tg.attrs.kkey, "k_mod_muoc4yodpvfpgvj"); assert.strictEqual(textOf0(tg), "The wreck"); assert.ok(!d.content.some((n) => n.attrs && n.attrs.role === "notes" && /From Kurator/.test(textOf0(n))), "no note");
  // export finds it under the same key, with the title
  const tg2 = buildPackage(src, "mara", {}).entities[0].targets[key]; assert.ok(tg2 && tg2.title === "The wreck" && tg2.toggle, JSON.stringify(tg2));
  // a later send with the same key and new text updates THAT toggle (no second one)
  const base1 = tg2.hash; const p2 = pkgOf({ kuratorId: "n", kodexId: "mara", kind: "npc", name: "Mara Voss", targets: { [key]: { markdown: "Ask about the wreck. New!", title: "The wreck", baseHash: base1 } } });
  const row2 = KI.planImport(src, p2).entities[0].rows[0]; assert.strictEqual(row2.status, "update"); KI.applyImport({ src, ws }, p2);
  const dialog2 = ws.store.mara.doc.content.find((n) => n.attrs && n.attrs.role === "dialog"); assert.strictEqual(dialog2.content.filter((n) => n.type === "toggle" && n.attrs.kkey).length, 1); assert.ok(/New!/.test(md({ type: "doc", content: dialog2.content.filter((n) => n.attrs && n.attrs.kkey)[0].content.slice(1) })));
  // beat:k_ on a location = a top-level toggle; the title can also come as `label`, or as the first bold line
  const { src: s2, ws: w2 } = makeWs(pages); KI.applyImport({ src: s2, ws: w2 }, pkgOf({ kuratorId: "l", kodexId: "heart", kind: "location", name: "Hearthhold", targets: { "beat:k_b1": { markdown: "The siren sounds.", label: "Alarm" }, "beat:k_b2": { markdown: "**Fog rolls in**\nThick." } } }));
  const tops = w2.store.heart.doc.content.filter((n) => n.type === "toggle" && n.attrs.kkey); assert.deepStrictEqual(tops.map((x) => [x.attrs.kkey, textOf0(x)]), [["k_b1", "Alarm"], ["k_b2", "Fog rolls in"]]);
  assert.strictEqual(KI.titleOf({ markdown: "x" }), null);
});
t("a Dialog section with a speaker is its own topic with the assignee – on a location too, nested too – and comes back into the same section", () => {
  const Q = (x) => ({ type: "blockquote", content: [P(x)] });
  const dlg = (who, kkey, ...body) => ({ type: "toggle", attrs: { open: true, role: "dialog", level: 0, who, kkey }, content: [P("Dialog"), ...body] });
  const pg = { ...pages, bar: { id: "bar", kind: "page", type: "district", title: "Bar", placeParent: "heart", doc: doc(sec("description", "Description", P("Loud."), dlg("mara", "d_abc12345", Q("Sit down."))), P("A scene."), dlg("mara", "d_zz", Q("Leave.")), dlg(null, null, Q("Nobody yet."))) } };
  const { src, ws } = makeWs(pg); const e = buildPackage(src, "bar", {}).entities.find((x) => x.id === "bar"); const tg = e.targets;
  assert.deepStrictEqual(e.toggles.map((x) => [x.key, x.dialog, x.assignee && x.assignee.id, x.assignee && x.assignee.name]), [["d_abc12345", true, "mara", "Mara Voss"], ["d_zz", true, "mara", "Mara Voss"], [e.toggles[2].key, true, null, null]]); assert.ok(/^d_/.test(e.toggles[2].key) && /Nobody yet/.test(tg["topic:" + e.toggles[2].key].markdown), "a Dialog without a speaker is a topic too (assignee null)");
  assert.ok(tg["topic:d_abc12345"] && tg["topic:d_abc12345"].dialog && tg["topic:d_abc12345"].assignee.id === "mara" && /Sit down/.test(tg["topic:d_abc12345"].markdown));
  assert.ok(!/Sit down/.test(tg.description.markdown) && /Loud/.test(tg.description.markdown), tg.description.markdown); // not sent twice
  assert.ok(!/Leave|Nobody yet/.test(JSON.stringify(e.body)) && !tg["note:dialog"] && /kodex-dialog:d_zz/.test(e.body.markdown) && new RegExp("kodex-dialog:" + e.toggles[2].key).test(e.body.markdown)); // markers in the text, lines only in their topics
  const plan = KI.planImport(src, pkgOf({ kuratorId: "k9", kodexId: "bar", kind: "location", name: "Bar", targets: { "topic:d_abc12345": { markdown: "> Sit down, friend.", baseHash: tg["topic:d_abc12345"].hash, title: "Dialog" } } }));
  const row = plan.entities[0].rows.find((r) => r.key === "topic:d_abc12345"); assert.ok(row && row.toggle, JSON.stringify(plan.entities[0].rows.map((r) => [r.key, r.toggle, r.status])));
  const res = KI.applyImport({ ws, src }, pkgOf({ kuratorId: "k9", kodexId: "bar", kind: "location", name: "Bar", targets: { "topic:d_abc12345": { markdown: "> Sit down, friend.", baseHash: tg["topic:d_abc12345"].hash, title: "Dialog" } } }), {});
  const nested = ws.store.bar.doc.content[0].content.find((n) => n.attrs && n.attrs.kkey === "d_abc12345"); assert.ok(nested && nested.attrs.who === "mara" && /Sit down, friend/.test(JSON.stringify(nested)) && res, JSON.stringify(ws.store.bar.doc).slice(0, 400));
});
t("race and age arrive in the Race and Age FIELDS (existing NPC, new NPC, race without a page), Kodex's own race is not overwritten", () => {
  const pg = { ...pages, forge: { id: "forge", kind: "page", type: "folk", title: "Ironborn", doc: doc(P("Smiths.")) },
    tov: { id: "tov", kind: "page", type: "npc", title: "Tovrek Harn", props: [], relations: [], doc: doc(P("Gruff.")) },
    own: { id: "own", kind: "page", type: "npc", title: "Own", props: [{ name: "Age", type: "text", value: "40" }], relations: [{ name: "Race", id: "heart", title: "Hearthhold" }], doc: doc(P("x")) } };
  const { src, ws } = makeWs(pg);
  const prof = (race, age) => ({ race, age });
  const r1 = KI.applyImport({ ws, src }, pkgOf({ kuratorId: "npc_t", kodexId: "tov", kind: "npc", name: "Tovrek Harn", profile: prof("Ironborn", "250"), targets: { "profile.race": { markdown: "Ironborn" }, "profile.age": { markdown: "250", baseHash: null } } }), { }); assert.ok(r1.ok);
  const tv = ws.store.tov; assert.ok(tv.relations.some((r) => r.name === "Race" && r.id === "forge"), JSON.stringify(tv.relations)); assert.ok(tv.props.some((q) => q.name === "Age" && q.value === "250"), JSON.stringify(tv.props));
  assert.ok(/250/.test(JSON.stringify(tv.doc)), "the age section is still written");
  // a race Kodex has no page for: kept as a property; a new NPC gets everything from `profile`
  const r2 = KI.applyImport({ ws, src }, pkgOf({ kuratorId: "npc_n", kodexId: null, kind: "npc", name: "Nova", profile: prof("Zyrn", "31") }), {}, { newId: () => "nova" }); assert.ok(r2.ok);
  assert.ok(ws.store.nova.props.some((q) => q.name === "Age" && q.value === "31") && ws.store.nova.props.some((q) => q.name === "Race" && q.value === "Zyrn"), JSON.stringify(ws.store.nova.props));
  // Kodex already has a race: it stays; the age is only overwritten when the age text is taken
  KI.applyImport({ ws, src }, pkgOf({ kuratorId: "npc_o", kodexId: "own", kind: "npc", name: "Own", profile: prof("Ironborn", "99"), targets: { "profile.race": { markdown: "Ironborn" } } }), {});
  assert.ok(ws.store.own.relations.some((r) => r.id === "heart") && !ws.store.own.relations.some((r) => r.id === "forge") && ws.store.own.props.find((q) => q.name === "Age").value === "40", JSON.stringify(ws.store.own));
});
function src0() { return makeWs(pages).src; }
console.log(n + " kurator import checks");
