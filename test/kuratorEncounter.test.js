/** Encounters made in Kurator come into Kodex as encounter pages (kind "encounter"), new and as updates with the three-way rule. */
const assert = require("assert");
const KI = require("../src/kuratorImport"); const EXP = require("../src/export");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.stack); process.exitCode = 1; } };
const P = (x) => ({ type: "paragraph", content: [{ type: "text", text: x }] });
const sec = (role, title, ...b) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...b] });
function makeWs(pages = {}) {
  const store = JSON.parse(JSON.stringify(pages)); const snaps = [];
  const ws = { store, snaps, getPage: (id) => (store[id] ? JSON.parse(JSON.stringify(store[id])) : null), savePage: (p) => { store[p.id] = JSON.parse(JSON.stringify(p)); return p; }, snapshotPage: (id) => snaps.push(id) };
  const metas = () => Object.values(store).map((p) => ({ id: p.id, title: p.title, type: p.type, kind: p.kind || "page", placeParent: null, places: [] }));
  const src = { name: "T", appVersion: "1", listPages: metas, getPage: ws.getPage, settings: () => ({}), timelineData: () => ({ timelines: [], events: [], players: [] }), getSynced: () => null };
  return { ws, src };
}
const pkgOf = (entities) => ({ format: "astratera-kurator-export", version: 1, schema: 2, source: { campaign: { id: "c", name: "Camp" } }, entities });
const enc = (extra) => ({ kuratorId: "enc_1", kodexId: null, kind: "encounter", name: "Toll Bridge", targets: { summary: { markdown: "A rotten bridge." }, description: { markdown: "Fog hangs low." }, "beat:hooks": { markdown: "A troll asks for coin.", title: "Hooks" }, "note:notes": { markdown: "**Notes**\nUse the mist.", title: "Notes" } }, ...extra });

t("a new Kurator encounter becomes a page of type encounter with its sections", () => {
  const { ws, src } = makeWs(); const r = KI.applyImport({ src, ws }, pkgOf([enc()]), {});
  assert.strictEqual(r.created, 1); const pg = Object.values(ws.store)[0]; assert.strictEqual(pg.type, "encounter"); assert.strictEqual(pg.title, "Toll Bridge");
  const roles = pg.doc.content.filter((x) => x.type === "toggle").map((x) => x.attrs.role); assert.ok(["summary", "description", "hooks", "notes"].every((x) => roles.includes(x)), roles.join());
  assert.strictEqual(pg.external.kurator.id, "enc_1");
});
t("the plan lists new encounters as new pages and presence stays read-only", () => {
  const { src } = makeWs(); const p = KI.planImport(src, pkgOf([enc({ targets: { summary: { markdown: "x" }, presence: { value: ["a"] } } })]));
  assert.strictEqual(p.counts.newEntities, 1); assert.strictEqual(p.entities[0].kind, "encounter"); assert.strictEqual(p.entities[0].rows.find((r) => r.key === "presence").status, "readonly");
});
t("an encounter is found again by Kodex id, by stored Kurator id and by name (encounters only)", () => {
  const { ws, src } = makeWs({ npc: { id: "npc", kind: "page", type: "npc", title: "Toll Bridge", doc: { type: "doc", content: [P("x")] } } });
  assert.strictEqual(KI.findPage(src, { kuratorId: "k", name: "Toll Bridge", kind: "encounter" }).match, "none"); // the NPC of the same name is not an encounter
  KI.applyImport({ src, ws }, pkgOf([enc()]), {}); const id = Object.keys(ws.store).find((k) => ws.store[k].type === "encounter");
  assert.strictEqual(KI.findPage(src, { kuratorId: "enc_1", name: "Other", kind: "encounter" }).match, "external");
  assert.strictEqual(KI.findPage(src, { kuratorId: "zzz", kodexId: id, name: "Other", kind: "encounter" }).match, "id");
  assert.strictEqual(KI.findPage(src, { kuratorId: "zzz", name: "toll bridge", kind: "encounter" }).match, "name");
});
t("an edit made in Kurator comes back as an update (base = the hash Kodex sent), a Kodex-side change is a conflict", () => {
  const { ws, src } = makeWs(); KI.applyImport({ src, ws }, pkgOf([enc()]), {}); const id = Object.keys(ws.store)[0];
  const hash = EXP.buildPackage(src, id, {}).entities[0].targets.summary.hash;
  const up = pkgOf([{ kuratorId: "enc_1", kodexId: id, kind: "encounter", name: "Toll Bridge", targets: { summary: { markdown: "A rotten bridge, guarded.", base: hash } } }]);
  const plan = KI.planImport(src, up); assert.strictEqual(plan.entities[0].rows[0].status, "update");
  const r = KI.applyImport({ src, ws }, up, {}); assert.deepStrictEqual(r.entities[0].applied, ["summary"]); assert.ok(JSON.stringify(ws.store[id].doc).includes("guarded")); assert.ok(ws.snaps.includes(id));
  // the DM now edits the summary in Kodex, Kurator (still on the old base) sends another change -> conflict, nothing applied by default
  ws.store[id].doc.content.find((x) => x.attrs && x.attrs.role === "summary").content[1] = P("Changed in Kodex");
  const conflict = pkgOf([{ kuratorId: "enc_1", kodexId: id, kind: "encounter", name: "Toll Bridge", targets: { summary: { markdown: "Third version", base: hash } } }]);
  assert.strictEqual(KI.planImport(src, conflict).entities[0].rows[0].status, "conflict"); const r2 = KI.applyImport({ src, ws }, conflict, {}); assert.deepStrictEqual(r2.entities[0].skipped, ["summary"]);
});
console.log(n + " passed");
