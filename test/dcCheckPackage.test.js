/** DC checks in the Kodex ⇄ Kurator package: export (dcChecks[], kodex-check links), import (new / update / conflict, id adoption, links in texts). */
const assert = require("assert"); const fs = require("fs"); const os = require("os"); const path = require("path");
const { Workspace } = require("../src/store"); const EXP = require("../src/export"); const KI = require("../src/kuratorImport"); const DC = require("../src/dcCheck"); const { mdToBlocks } = require("../src/mdDoc");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.stack.split("\n").slice(0, 4).join("\n       ")); process.exitCode = 1; } };
const P = (...c) => ({ type: "paragraph", content: c.map((x) => (typeof x === "string" ? { type: "text", text: x } : x)) });
const sec = (role, title, ...b) => ({ type: "toggle", attrs: { open: true, role, level: 0 }, content: [P(title), ...b] });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-dc-")); const ws = new Workspace(dir).init("T");
const src = () => ({ name: "T", appVersion: "1", listPages: () => ws.listPages(), getPage: (id) => ws.getPage(id), settings: () => ws.settings(), timelineData: () => ws.timelineData(), getSynced: (id) => ws.getSynced(id), dcChecks: () => ws.dcChecks() });
const mk = (id, title, type, doc) => ws.savePage({ id, kind: "page", parentId: null, type, title, tags: [], props: [], relations: [], doc: { type: "doc", content: doc } });

const hum = ws.saveDcCheck({ name: "Notice the hum", checkType: "perception", mode: "scale", table: [{ dc: 10, text: "You hear a faint hum." }, { dc: 15, text: "It repeats every few seconds." }] });
const frame = ws.saveDcCheck({ name: "Rusted frame", checkType: "wisdom", mode: "passfail", conditions: [{ trigger: "success", dc: 14, text: "A pulse." }, { trigger: "failure", dc: 14, text: "Wind." }, { trigger: "failure", occurrence: 2, text: "Nothing here." }] });
mk("npc1", "Joss", "npc", [P("Hi."), sec("dcchecks", "DC Checks", P({ type: "dcCheck", attrs: { id: hum.id } }), P({ type: "dcCheck", attrs: { id: frame.id } })), sec("history", "History", P("Old "), P({ type: "dcCheck", attrs: { id: hum.id } }))]);
mk("npc2", "Mara", "npc", [P("No checks here.")]);

t("store: checks persist in dcchecks.json, usage lists the pages", () => {
  assert.ok(fs.existsSync(path.join(dir, "dcchecks.json"))); assert.strictEqual(new Workspace(dir).init().dcChecks().length, 2);
  assert.deepStrictEqual(ws.dcCheckUsage()[hum.id].map((x) => x.id), ["npc1"]); assert.strictEqual(ws.dcCheckUsage()[frame.id].length, 1);
  const again = ws.saveDcCheck({ ...hum, name: "Hum" }); assert.strictEqual(again.id, hum.id); assert.strictEqual(again.createdAt, hum.createdAt); assert.strictEqual(ws.dcChecks().length, 2); ws.saveDcCheck({ ...hum, name: "Notice the hum" });
});
t("export: the section carries kodex-check links, dcChecks[] has the used checks only", () => {
  const pkg = EXP.buildPackage(src(), "npc1", {}); const e = pkg.entities.find((x) => x.id === "npc1");
  const s = e.sections.find((x) => x.role === "dcchecks"); assert.ok(s.markdown.includes(`[DC check: Notice the hum](kodex-check:${hum.id})`), s.markdown); assert.ok(s.markdown.includes(`kodex-check:${frame.id}`));
  assert.strictEqual(e.targets["note:dcchecks"].markdown.includes("kodex-check:"), true);
  assert.deepStrictEqual(pkg.dcChecks.map((c) => c.id).sort(), [hum.id, frame.id].sort()); const pc = pkg.dcChecks.find((c) => c.id === hum.id);
  assert.deepStrictEqual(pc.table, [{ dc: 10, markdown: "You hear a faint hum." }, { dc: 15, markdown: "It repeats every few seconds." }]); assert.strictEqual(pc.mode, "scale"); assert.strictEqual(pc.kuratorId, null); assert.strictEqual(pc.hash, DC.hashOf(hum));
  assert.ok(!("rollLog" in pc) && !("conditionId" in pc));
  assert.strictEqual(EXP.buildPackage(src(), "npc2", {}).dcChecks, undefined);
});
t("the plain text form says DC check: Name", () => { const e = EXP.buildPackage(src(), "npc1", {}).entities[0]; assert.ok(e.sections.find((x) => x.role === "dcchecks").text.includes("DC check: Notice the hum")); });
t("a kodex-check link in Markdown becomes a chip; the chip renders back to the same link", () => {
  const blocks = mdToBlocks(`Listen. [DC check: Notice the hum](kodex-check:${hum.id}) Then wait.`); const inl = blocks[0].content; assert.deepStrictEqual(inl.find((x) => x.type === "dcCheck"), { type: "dcCheck", attrs: { id: hum.id } });
  const back = EXP.renderDoc({ type: "doc", content: blocks }, { check: (id) => ({ label: id === hum.id ? "Notice the hum" : "x" }) }, "md"); assert.ok(back.includes(`[DC check: Notice the hum](kodex-check:${hum.id})`), back);
});
const base = (c) => DC.hashOf(c);
const incoming = (over = {}) => ({ format: "astratera-kurator-export", version: 1, schema: 2, source: { campaign: { id: "c", name: "C" } }, entities: [], dcChecks: [], ...over });
t("import: a check Kurator made is new in Kodex, adopts Kurator's id, texts link to it", () => {
  const kc = { kuratorId: "dcc_kur1", kodexId: null, name: "Pick the lock", checkType: "sleightOfHand", mode: "scale", stackTiers: true, table: [{ dc: 12, markdown: "Click." }, { dc: 18, markdown: "Silent." }], conditions: [] };
  const pkg = incoming({ dcChecks: [kc], entities: [{ kuratorId: "npc_k", kodexId: null, kind: "npc", name: "Locksmith", targets: { summary: { markdown: "A tinkerer." }, "note:dcchecks": { markdown: "[DC check: Pick the lock](kodex-check:dcc_kur1)", title: "DC Checks" } } }] });
  const plan = KI.planImport(src(), pkg); assert.strictEqual(plan.checks.length, 1); assert.strictEqual(plan.checks[0].status, "new"); assert.strictEqual(plan.checks[0].id, "dcc_kur1"); assert.strictEqual(plan.counts.checks, 1);
  const r = KI.applyImport({ src: src(), ws }, pkg, {}); assert.strictEqual(r.checks[0].applied, true);
  const saved = ws.getDcCheck("dcc_kur1"); assert.strictEqual(saved.name, "Pick the lock"); assert.strictEqual(saved.external.kurator.id, "dcc_kur1"); assert.deepStrictEqual(saved.table.map((x) => x.dc), [12, 18]);
  const page = ws.getPage(r.entities[0].kodexId); assert.ok(JSON.stringify(page.doc).includes('"dcCheck"') && JSON.stringify(page.doc).includes("dcc_kur1"));
});
t("import: unchanged in Kodex since the base → update; changed in Kodex → conflict, kept by default", () => {
  const sent = EXP.buildPackage(src(), "npc1", {}).dcChecks.find((c) => c.id === hum.id);
  const edited = { ...sent, kuratorId: "dcc_k_hum", kodexId: hum.id, table: [{ dc: 10, markdown: "You hear a faint hum from behind the wall." }, ...sent.table.slice(1)], base: sent.hash };
  const plan = KI.planImport(src(), incoming({ dcChecks: [edited] })); assert.strictEqual(plan.checks[0].status, "update"); assert.strictEqual(plan.checks[0].defaultAction, "take");
  // the DM changes the check in Kodex meanwhile
  ws.saveDcCheck({ ...ws.getDcCheck(hum.id), name: "Hum (DM)" });
  const plan2 = KI.planImport(src(), incoming({ dcChecks: [edited] })); assert.strictEqual(plan2.checks[0].status, "conflict"); assert.strictEqual(plan2.checks[0].defaultAction, "skip");
  const r = KI.applyImport({ src: src(), ws }, incoming({ dcChecks: [edited] }), {}); assert.strictEqual(r.checks[0].applied, false); assert.strictEqual(ws.getDcCheck(hum.id).name, "Hum (DM)");
  const r2 = KI.applyImport({ src: src(), ws }, incoming({ dcChecks: [edited] }), { checks: { dcc_k_hum: "take" } }); assert.strictEqual(r2.checks[0].applied, true); assert.ok(ws.getDcCheck(hum.id).table[0].text.includes("behind the wall"));
  assert.strictEqual(ws.getDcCheck(hum.id).external.kurator.id, "dcc_k_hum");
});
t("import: identical check is 'same', Kurator-unchanged is 'kodex'; no base is a conflict; unusable ones are dropped", () => {
  const sent = EXP.buildPackage(src(), "npc1", {}).dcChecks.find((c) => c.id === frame.id);
  assert.strictEqual(KI.planImport(src(), incoming({ dcChecks: [{ ...sent, kodexId: frame.id, kuratorId: "k1", base: sent.hash }] })).checks[0].status, "same");
  const changed = ws.saveDcCheck({ ...ws.getDcCheck(frame.id), name: "Frame v2" });
  assert.strictEqual(KI.planImport(src(), incoming({ dcChecks: [{ ...sent, kodexId: frame.id, kuratorId: "k1", base: sent.hash }] })).checks[0].status, "kodex");
  const c = KI.planImport(src(), incoming({ dcChecks: [{ ...sent, name: "Else", kodexId: frame.id, kuratorId: "k1" }] })).checks[0]; assert.strictEqual(c.status, "conflict"); assert.ok(c.nobase);
  assert.strictEqual(KI.planImport(src(), incoming({ dcChecks: [{ name: "junk", checkType: "nope" }, null] })).checks.length, 0); void changed;
});
t("a link to Kurator's id in a text is rewritten to the Kodex id when the check already existed under another id", () => {
  const sent = EXP.buildPackage(src(), "npc1", {}).dcChecks.find((c) => c.id === frame.id);
  const pkg = incoming({ dcChecks: [{ ...sent, kodexId: frame.id, kuratorId: "dcc_kz", base: sent.hash }], entities: [{ kuratorId: "npc_z", kodexId: null, kind: "npc", name: "Zed", targets: { "note:notes": { markdown: "See [DC check: Frame v2](kodex-check:dcc_kz)", title: "Notes" } } }] });
  const r = KI.applyImport({ src: src(), ws }, pkg, {}); const doc = JSON.stringify(ws.getPage(r.entities[0].kodexId).doc); assert.ok(doc.includes(frame.id) && !doc.includes("dcc_kz"), doc);
});
console.log(n + " passed");
