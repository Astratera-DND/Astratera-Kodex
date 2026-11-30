/** Unit tests: Kurator export package (selection, rendering, sections, stat block, checkpoints off by default, zip). */
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const X = require("../src/export");
const { writeZip } = require("../src/zip");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("  ok   " + name); };

const txt = (s, marks) => ({ type: "text", text: s, ...(marks ? { marks: marks.map((m) => (typeof m === "string" ? { type: m } : m)) } : {}) });
const P = (...c) => ({ type: "paragraph", content: c.map((x) => (typeof x === "string" ? txt(x) : x)) });
const sec = (role, title, ...body) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...body] });
const mention = (id, label) => ({ type: "pageMention", attrs: { id, label } });
const doc = (...c) => ({ type: "doc", content: c });
const stat = { name: "Mara Voss", size: "Medium", type: "humanoid", cr: "2", ac: 14, hp: 30, skills: "Stealth +6, Perception +3", abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 12, cha: 16 }, actions: [{ name: "Pistol", text: "+4 to hit, 1d8+2" }] };

// workspace: Karthy Reach (region) > Hearthhold (city) > Docks (district); NPCs: Mara (Hearthhold, stat block), Joss (Docks), Tess (card only), Rex (monster in Docks); Elsewhere (city) with Nobody
const pages = {
  reach: { id: "reach", title: "Karthy Reach", type: "region", doc: doc(P("Outer rim region.")) },
  heart: { id: "heart", title: "Hearthhold-47", type: "city", placeParent: "reach", icon: "🏙️", tags: [{ label: "city", color: "blue" }], cover: { src: "assets/aa-cover.png" }, props: [{ name: "Population", type: "text", value: "12,000" }, { name: "Empty", type: "text", value: "" }],
    doc: doc(sec("summary", "Summary", P("A ", txt("walled", ["bold"]), " port city.")), sec("secrets", "Secrets", P("The mayor is a cultist.")), P("Loose note with ", mention("mara", "Mara Voss"), "."), { type: "pageCard", attrs: { id: "tess", title: "Tess" } }, { type: "sharedBlock", attrs: { id: "sb1" } }) },
  docks: { id: "docks", title: "The Docks", type: "district", placeParent: "heart", doc: doc(P("Smells of fish.")) },
  mara: { id: "mara", title: "Mara Voss", type: "npc", places: ["heart"], relations: [{ name: "Folk", id: "humans", title: "Humans" }], updatedAt: "2026-11-01T10:00:00.000Z", external: { kurator: { id: "npc_abc" } }, doc: doc(sec("summary", "Summary", P("Harbour master.")), sec("age", "Age", P("Mid-forties")), sec("secrets", "Secrets", P("Smuggler.")), { type: "statBlock", attrs: { data: stat } }, P("Knows ", mention("joss", "Joss"), " and ", mention("ghost", "Ghost"), ".")), props: [{ name: "Age", type: "number", value: 41 }], tags: [{ label: "ally" }] },
  joss: { id: "joss", title: "Joss", type: "npc", places: ["docks"], doc: doc(P("Dock worker. "), { type: "image", attrs: { src: "assets/bb-joss.png" } }) },
  tess: { id: "tess", title: "Tess", type: "npc", doc: doc(sec("summary", "Summary", P("Courier.")), P("x")) },
  rex: { id: "rex", title: "Rex", type: "monster", places: ["docks"], doc: doc(P("Big.")) },
  else_: { id: "else_", title: "Elsewhere", type: "city", doc: doc(P("far")) },
  nobody: { id: "nobody", title: "Nobody", type: "npc", places: ["else_"], doc: doc(P("-")) },
  humans: { id: "humans", title: "Humans", type: "folk", doc: doc(P("-")) },
  ghost: { id: "ghost", title: "Ghost", type: "item", doc: doc(P("-")) },
};
const metas = () => Object.values(pages).map((p) => ({ id: p.id, title: p.title, type: p.type, placeParent: p.placeParent || null, places: p.places || [] }));
const events = [
  { id: "e1", timeline: "campaign", title: "Landing", at: 1, to: null, track: "party", text: "The party lands.", doc: null, linked: ["heart", "mara"], kinds: ["normal"] },
  { id: "e2", timeline: "campaign", title: "Ambush", at: 2, to: null, track: "party", text: "At night.", doc: null, linked: ["else_"], kinds: ["normal"] },
];
const tl = { id: "campaign", name: "Campaign", kind: "campaign", scale: "ordinal", unit: "", current: "e1", tracks: [{ id: "party", name: "Party" }], ranges: [] };
const src = { name: "Test Camp", appVersion: "9.9.9", listPages: metas, getPage: (id) => pages[id] || null, settings: () => ({ name: "Test Camp" }), timelineData: () => ({ timelines: [tl], players: [], events }), getSynced: (id) => (id === "sb1" ? { id, doc: doc(P("Shared line.")) } : null) };

t("selection: place + sub-places + NPC residents (default types), not other types or other places", () => {
  const p = X.planExport(src, "heart", {});
  assert.deepStrictEqual(p.items.map((i) => i.id), ["heart", "docks", "mara", "joss", "tess"]);
  assert.strictEqual(p.items.find((i) => i.id === "tess").source, "card");
  assert.strictEqual(p.items.find((i) => i.id === "joss").via.id, "docks");
  assert.deepStrictEqual(p.types, { npc: 3, monster: 1 });
});
t("options: no sub-places, no cards, all types", () => {
  assert.deepStrictEqual(X.planExport(src, "heart", { subPlaces: false, cards: false }).items.map((i) => i.id), ["heart", "mara"]);
  assert.ok(X.planExport(src, "heart", { types: ["*"] }).items.some((i) => i.id === "rex"));
  assert.deepStrictEqual(X.planExport(src, "heart", { residents: false }).items.map((i) => i.id), ["heart", "docks"]);
});
t("toggle checkbox and heading-looking items are written out", () => {
  const d = { type: "doc", content: [{ type: "toggle", attrs: { open: true, level: 0, check: true }, content: [P("Mining comp"), P("body")] }, { type: "bulletList", content: [{ type: "listItem", attrs: { level: 2 }, content: [P("Big bullet")] }] }, { type: "taskList", content: [{ type: "taskItem", attrs: { checked: false, level: 1 }, content: [P("Big to-do")] }] }] };
  const md = X.renderDoc(d, {}, "md"); assert.ok(md.includes("**☑ Mining comp**"), md); assert.ok(md.includes("- ## Big bullet"), md); assert.ok(md.includes("- [ ] # Big to-do"), md);
  const tx = X.renderDoc(d, {}, "text"); assert.ok(tx.includes("☑ Mining comp") && tx.includes("• Big bullet") && !tx.includes("#"), tx);
});
t("a page that is not a place exports alone; unknown id throws", () => { assert.deepStrictEqual(X.planExport(src, "mara", {}).items.map((i) => i.id), ["mara"]); assert.throws(() => X.planExport(src, "zzz", {})); });
t("kinds", () => { assert.deepStrictEqual(["district", "npc", "monster", "item", "faction", "x"].map(X.kindOf), ["location", "npc", "creature", "item", "faction", "note"]); });

const pkg = X.buildPackage(src, "heart", {}, { now: new Date("2026-11-09T10:00:00Z") });
const E = (id) => pkg.entities.find((e) => e.id === id);
t("package header and groups (places tree)", () => {
  assert.strictEqual(pkg.format, "astratera-kodex-export"); assert.strictEqual(pkg.version, 2); assert.strictEqual(pkg.schema, 2); assert.strictEqual(pkg.app, "kodex"); assert.strictEqual(pkg.root, "heart");
  assert.strictEqual(pkg.source.workspace, "Test Camp"); assert.strictEqual(pkg.source.version, "9.9.9");
  assert.deepStrictEqual(pkg.groups.map((g) => [g.id, g.parentId]), [["heart", null], ["docks", "heart"]]); // the root's own parent is outside the package
});
t("location entity: sections, hidden flag, props, tags, icon, expanded synced block", () => {
  const h = E("heart"); assert.strictEqual(h.kind, "location"); assert.deepStrictEqual(h.path, ["Karthy Reach"]); assert.strictEqual(h.icon, "🏙️");
  assert.deepStrictEqual(h.tags, ["city"]); assert.deepStrictEqual(h.props, [{ name: "Population", type: "text", value: "12,000" }]);
  const s = h.sections.find((x) => x.role === "summary"); assert.strictEqual(s.markdown, "A **walled** port city."); assert.strictEqual(s.text, "A walled port city."); assert.strictEqual(s.hidden, false);
  const sec2 = h.sections.find((x) => x.role === "secrets"); assert.strictEqual(sec2.hidden, true); assert.strictEqual(sec2.text, "The mayor is a cultist.");
  assert.ok(h.body.text.includes("Shared line.")); assert.ok(h.body.markdown.includes("[Mara Voss](kodex:mara)")); assert.ok(!h.body.text.includes("cultist")); assert.strictEqual(h.summary, "A walled port city.");
  assert.strictEqual(h.cover, "assets/aa-cover.png"); assert.ok(h.body.markdown.includes("**[Tess](kodex:tess)** – Courier."));
});
t("NPC entity: where it lives, stat block in Kurator format (not in the text), mentions with inPackage", () => {
  const m = E("mara"); assert.strictEqual(m.kind, "npc"); assert.deepStrictEqual(m.location.path, ["Karthy Reach", "Hearthhold-47"]); assert.strictEqual(m.location.id, "heart");
  assert.ok(m.statblock && typeof m.statblock === "object"); assert.ok(JSON.stringify(m.statblock).includes("Pistol")); assert.ok(!m.body.text.includes("Pistol") && !m.body.markdown.includes("Pistol"));
  assert.deepStrictEqual(m.mentions.map((x) => [x.id, x.inPackage]).sort(), [["ghost", false], ["joss", true]]);
  assert.deepStrictEqual(m.props, [{ name: "Age", type: "number", value: "41" }]); assert.deepStrictEqual(m.tags, ["ally"]);
  assert.strictEqual(m.links.lore, "astratera-lore://open/Test%20Camp/mara?focus=0"); assert.strictEqual(m.statblock && E("joss").statblock, null);
});
t("residents: via place, images collected, assets list", () => {
  assert.strictEqual(E("joss").location.id, "docks"); assert.deepStrictEqual(E("joss").images, ["assets/bb-joss.png"]); assert.strictEqual(E("tess").location.via, "card");
  assert.deepStrictEqual(pkg.assets, [{ src: "assets/aa-cover.png" }, { src: "assets/bb-joss.png" }]);
});
t("hidden sections can be left out (with a warning)", () => {
  const p = X.buildPackage(src, "heart", { hidden: false });
  assert.ok(!p.entities.find((e) => e.id === "heart").sections.some((s) => s.role === "secrets")); assert.ok(p.warnings.some((w) => /hidden from players left out/.test(w)));
});
t("excluded pages are left out; the root cannot be excluded", () => {
  const p = X.buildPackage(src, "heart", { exclude: ["joss", "heart"] }); assert.deepStrictEqual(p.entities.map((e) => e.id), ["heart", "docks", "mara", "tess"]);
  assert.strictEqual(p.entities.find((e) => e.id === "mara").mentions.find((x) => x.id === "joss").inPackage, false);
});
t("v2 additions: scope, updatedAt, hashes, profile, kuratorId, image, presentHere / children", () => {
  assert.deepStrictEqual(pkg.scope, { rootId: "heart", entityIds: ["heart", "docks", "mara", "joss", "tess"] });
  const m = E("mara"); assert.strictEqual(m.updatedAt, "2026-11-01T10:00:00.000Z"); assert.strictEqual(m.kuratorId, "npc_abc"); assert.strictEqual(E("joss").kuratorId, null);
  assert.deepStrictEqual(m.profile, { race: "Humans", age: "Mid-forties" }); assert.deepStrictEqual(E("joss").profile, { race: "", age: "" });
  const s = m.sections.find((x) => x.role === "summary"); assert.ok(/^[0-9a-f]{40}$/.test(s.hash)); assert.strictEqual(s.hash, require("crypto").createHash("sha1").update(s.markdown).digest("hex"));
  assert.deepStrictEqual(E("heart").image, { file: "assets/aa-cover.png", kind: "cover" }); assert.strictEqual(E("mara").image, null); assert.deepStrictEqual(E("joss").image, { file: "assets/bb-joss.png", kind: "image" });
  assert.deepStrictEqual(E("heart").presentHere, ["mara", "tess"]); /* tess is only a card on the page – a card puts her there too */ assert.deepStrictEqual(E("heart").children, ["docks"]);
  assert.deepStrictEqual(E("heart").presentHereDeep.sort(), ["joss", "mara", "tess"]); assert.deepStrictEqual(E("docks").presentHere, ["joss"]);
  assert.deepStrictEqual(m.statblock.skills, { Stealth: 2, Perception: 1 }); assert.deepStrictEqual(m.statblock.skillOverrides, {});
});
t("checkpoints are OFF by default", () => {
  assert.strictEqual(pkg.checkpoints, undefined); assert.strictEqual(pkg.options.checkpoints.enabled, false);
  assert.strictEqual(X.normOptions({ checkpoints: { enabled: "yes" } }).checkpoints.enabled, false); // only a real true switches it on
  assert.strictEqual(X.buildPackage(src, "heart", { checkpoints: {} }).checkpoints, undefined);
});
t("checkpoints on: all milestones, or only those linked to exported pages", () => {
  const all = X.buildPackage(src, "heart", { checkpoints: { enabled: true } }).checkpoints;
  assert.strictEqual(all.timeline.name, "Campaign"); assert.strictEqual(all.current, "e1"); assert.deepStrictEqual(all.items.map((i) => [i.title, i.rank, i.track]), [["Landing", 1, "Party"], ["Ambush", 2, "Party"]]);
  assert.deepStrictEqual(all.items[0].pages, ["heart", "mara"]); assert.deepStrictEqual(all.items[1].pages, []);
  const linked = X.buildPackage(src, "heart", { checkpoints: { enabled: true, scope: "linked" } }).checkpoints; assert.deepStrictEqual(linked.items.map((i) => i.title), ["Landing"]);
});
t("renderer: lists, tasks, table, quote, code, links, escaping", () => {
  const li = (...c) => ({ type: "listItem", content: c });
  const d = doc({ type: "heading", attrs: { level: 2 }, content: [txt("Title")] }, { type: "bulletList", content: [li(P("a")), li(P("b"), { type: "bulletList", content: [li(P("c"))] })] }, { type: "orderedList", content: [li(P("x")), li(P("y"))] },
    { type: "blockquote", content: [P("quoted")] }, { type: "codeBlock", content: [txt("let a;")] }, P(txt("site", [{ type: "link", attrs: { href: "https://x.y" } }]), " and 2*3_4"),
    { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", content: [P("H1")] }, { type: "tableHeader", content: [P("H2")] }] }, { type: "tableRow", content: [{ type: "tableCell", content: [P("1")] }, { type: "tableCell", content: [P("2")] }] }] });
  const md = X.renderDoc(d, {}, "md");
  assert.ok(md.startsWith("## Title\n\n- a\n- b\n  - c\n\n1. x\n2. y\n\n> quoted\n\n```\nlet a;\n```")); assert.ok(md.includes("[site](https://x.y) and 2\\*3\\_4")); assert.ok(md.includes("| H1 | H2 |\n| --- | --- |\n| 1 | 2 |"));
  const tx = X.renderDoc(d, {}, "text"); assert.ok(tx.includes("• a") && tx.includes("2*3_4") && !tx.includes("**") && !tx.includes("```"));
});
t("renderer: timeline event blocks and page timeline", () => {
  const ctx = { event: (id) => (id === "e1" ? { title: "Landing", when: "Milestone 1", text: "The party lands." } : null), eventsOfPage: () => [{ title: "Landing", when: "Milestone 1" }] };
  assert.strictEqual(X.renderDoc(doc({ type: "timelineEvent", attrs: { eventId: "e1" } }), ctx, "md"), "**Milestone 1: Landing**\n\nThe party lands.");
  assert.strictEqual(X.renderDoc(doc({ type: "timelineBlock", attrs: {} }), ctx, "text"), "• Milestone 1: Landing");
});
t("zip: round trip with Python's zipfile (names, content, UTF-8, stored png)", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 250, 251, 252]);
  const { buffer, missing } = X.packageZip(pkg, (rel) => (rel === "assets/aa-cover.png" ? png : null));
  assert.deepStrictEqual(missing, ["assets/bb-joss.png"]);
  const f = path.join(os.tmpdir(), "kodex-export-test-" + process.pid + ".zip"); fs.writeFileSync(f, buffer);
  const py = `import zipfile,json,sys
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
names=sorted(z.namelist()); d=json.loads(z.read('export.json').decode('utf8'))
print(json.dumps({'names':names,'format':d['format'],'n':len(d['entities']),'png':list(z.read('assets/aa-cover.png')),'name0':d['entities'][0]['name']}))`;
  const out = JSON.parse(cp.execFileSync("python3", ["-I", "-c", py, f]).toString()); fs.unlinkSync(f);
  assert.deepStrictEqual(out.names, ["README.txt", "assets/aa-cover.png", "export.json"]); assert.strictEqual(out.format, "astratera-kodex-export"); assert.strictEqual(out.n, 5); assert.deepStrictEqual(out.png, [...png]); assert.strictEqual(out.name0, "Hearthhold-47");
});
t("zip: UTF-8 file names and unsafe names are cleaned", () => {
  const f = path.join(os.tmpdir(), "kodex-zip2-" + process.pid + ".zip"); fs.writeFileSync(f, writeZip([{ name: "../äö/x.txt", data: "hé" }, { name: "/abs/y.txt", data: Buffer.alloc(5000, 1) }]));
  const out = cp.execFileSync("python3", ["-I", "-c", "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print('|'.join(z.namelist()));print(z.read(z.namelist()[0]).decode('utf8'))", f]).toString(); fs.unlinkSync(f);
  assert.strictEqual(out, "äö/x.txt|abs/y.txt\nhé\n");
});
t("file base name", () => { assert.strictEqual(X.fileBase(pkg), "hearthhold-47-2026-11-09-100000"); assert.strictEqual(X.slugOf("Äther & Co."), "ather-co"); });
console.log(n + " passed");
