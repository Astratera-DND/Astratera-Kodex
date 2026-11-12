/** NPC names: store level. */
const assert = require("assert"); const fs = require("fs"); const os = require("os"); const path = require("path");
const { Workspace } = require("../src/store");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.message); process.exitCode = 1; } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-names-")); const ws = new Workspace(dir).init(); const FOLK = "11111111-1111-4111-8111-111111111111";
t("names are split on lines and commas, trimmed, per folk", () => { const r = ws.addNames("  Aldric,  Bera\nCorin ;  \n\n", FOLK); assert.deepStrictEqual(r.added.map((x) => x.name), ["Aldric", "Bera", "Corin"]); assert.strictEqual(r.skipped, 0); assert.ok(r.added.every((x) => x.folk === FOLK && !x.used)); });
t("duplicates in the same folk are skipped (case-insensitive), other folk may reuse a name", () => { const r = ws.addNames(["aldric", "Dara"], FOLK); assert.strictEqual(r.added.length, 1); assert.strictEqual(r.skipped, 1); assert.strictEqual(ws.addNames("Aldric", "").added.length, 1); });
t("an invalid folk id falls back to unsorted", () => assert.strictEqual(ws.addNames("Zed", "../etc").added[0].folk, ""));
t("update: rename, move, note, used + where", () => {
  const nm = ws.names().find((x) => x.name === "Bera"); const u = ws.updateName(nm.id, { name: " Bera  Stone ", note: "smith", used: true, usedOn: FOLK });
  assert.strictEqual(u.name, "Bera Stone"); assert.strictEqual(u.note, "smith"); assert.strictEqual(u.used, true); assert.strictEqual(u.usedOn, FOLK);
  assert.strictEqual(ws.updateName(nm.id, { used: false }).usedOn, null); assert.strictEqual(ws.updateName("nope", {}), null);
});
t("persisted and deletable", () => { const w2 = new Workspace(dir); const nm = w2.names()[0]; assert.ok(w2.names().length >= 6); assert.strictEqual(w2.deleteName(nm.id), true); assert.strictEqual(w2.deleteName(nm.id), false); assert.strictEqual(new Workspace(dir).names().find((x) => x.id === nm.id), undefined); });
console.log(n + " names checks passed");
