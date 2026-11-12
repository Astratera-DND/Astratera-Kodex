/** DC checks: model (Kurator's shape), resolve rules (scale + pass/fail ladder), package form, hashes. */
const assert = require("assert"); const D = require("../src/dcCheck");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.stack.split("\n").slice(0, 3).join("\n       ")); process.exitCode = 1; } };

const perception = () => D.normalize({ id: "dcc_x1", name: "Notice the hum", checkType: "perception", mode: "scale", stackTiers: true, table: [{ dc: 15, text: "It repeats every few seconds." }, { dc: 10, text: "You hear a faint hum." }] });
const ladder = () => D.normalize({ id: "dcc_x2", name: "Rusted frame", checkType: "perception", mode: "passfail", conditions: [
  { trigger: "failure", dc: 14, occurrence: 1, text: "Just the wind." }, { trigger: "failure", dc: 99, occurrence: 2, text: "You are sure there is nothing here." },
  { trigger: "success", dc: 14, occurrence: 1, text: "A faint pulse behind the door." }, { trigger: "nat1", occurrence: 1, text: "You knock something loose." }, { trigger: "nat20", occurrence: 1, text: "You pinpoint the exact spot." }] });

t("types: 18 skills + 6 abilities, labels, default modes", () => {
  assert.strictEqual(D.CHECK_TYPES.length, 24); assert.strictEqual(D.typeLabel("sleightOfHand"), "Sleight of Hand"); assert.strictEqual(D.typeLabel("animalHandling"), "Animal Handling");
  assert.strictEqual(D.defaultMode("wisdom"), "passfail"); assert.strictEqual(D.defaultMode("stealth"), "scale");
});
t("normalize repairs anything and never throws", () => {
  for (const bad of [null, undefined, 5, "x", [], { table: "no", conditions: 3, checkType: "nope" }]) { const c = D.normalize(bad); assert.ok(/^dcc_/.test(c.id)); assert.strictEqual(c.checkType, "perception"); assert.ok(Array.isArray(c.table) && Array.isArray(c.conditions)); }
  const c = D.normalize({ table: [{ dc: 99, text: "a" }, { dc: -3 }, null], conditions: [{ trigger: "bogus" }, { trigger: "nat20", dc: 3 }] }); assert.deepStrictEqual(c.table.map((r) => r.dc), [0, 40]); assert.strictEqual(c.conditions.length, 1);
});
t("the table is sorted by DC; success and failure share one DC", () => {
  assert.deepStrictEqual(perception().table.map((r) => r.dc), [10, 15]); const l = ladder(); assert.ok(l.conditions.filter((k) => k.trigger === "success" || k.trigger === "failure").every((k) => k.dc === 14));
  assert.deepStrictEqual(l.conditions.map((k) => k.trigger + k.occurrence), ["success1", "failure1", "failure2", "nat11", "nat201"]);
});
t("mode: stored, else from the content", () => {
  assert.strictEqual(D.modeOf(D.normalize({ checkType: "stealth", conditions: [{ trigger: "success", dc: 10, text: "x" }] })), "passfail"); assert.strictEqual(D.modeOf(D.normalize({ checkType: "wisdom" })), "passfail"); assert.strictEqual(D.modeOf(perception()), "scale");
  assert.strictEqual(D.passDc(perception()), 10); assert.strictEqual(D.passDc(ladder()), 14);
});
t("scale: a roll reveals every row up to it, lowest first (stackTiers)", () => {
  const c = perception(); assert.deepStrictEqual(D.resolve(c, [9]).revealed, []); assert.deepStrictEqual(D.resolve(c, [10]).revealed.map((r) => r.dc), [10]); assert.deepStrictEqual(D.resolve(c, [16]).revealed.map((r) => r.dc), [10, 15]);
  assert.deepStrictEqual(D.resolve({ ...c, stackTiers: false }, [16]).revealed.map((r) => r.dc), [15]); assert.strictEqual(D.resolve(c, []).revealed.length, 0); assert.strictEqual(D.resolve(c, [3, 17]).roll, 17);
});
t("pass/fail: success / failure at the shared DC, occurrence counted over the log", () => {
  const c = ladder(); const r = (rolls) => D.resolve(c, rolls);
  assert.strictEqual(r([14]).outcome, "success"); assert.strictEqual(r([14]).revealed[0].text, "A faint pulse behind the door.");
  assert.strictEqual(r([13]).outcome, "failure"); assert.strictEqual(r([13]).revealed[0].text, "Just the wind.");
  assert.strictEqual(r([5, 6]).revealed[0].text, "You are sure there is nothing here."); assert.strictEqual(r([5, 6]).revealed[0].occurrence, 2);   // 2nd failure replaces the 1st
  assert.strictEqual(r([5, 6, 7]).revealed[0].occurrence, 2);                                                                                       // no 3rd defined: stays at the highest reached
  assert.strictEqual(r([5, 20]).outcome, "success"); assert.strictEqual(r([5, 12, 14]).revealed.length, 1);
});
t("natural 1 / 20 add their own outcome and also count as failure / success", () => {
  const c = ladder(); const a = D.resolve(c, [1]); assert.deepStrictEqual(a.revealed.map((x) => x.trigger), ["failure", "nat1"]); assert.strictEqual(a.revealed[1].text, "You knock something loose.");
  const b = D.resolve(c, [20]); assert.deepStrictEqual(b.revealed.map((x) => x.trigger), ["success", "nat20"]);
  assert.strictEqual(D.resolve(c, [1, 2]).revealed[0].occurrence, 2); // the 1 counted as the first failure
});
t("allowBoth shows the scale and the outcomes together", () => {
  const c = D.normalize({ ...perception(), mode: "scale", allowBoth: true, conditions: [{ trigger: "failure", dc: 12, text: "nothing" }] }); const r = D.resolve(c, [5]); assert.deepStrictEqual(r.revealed.map((x) => x.kind), ["condition"]);
  const r2 = D.resolve(c, [16]); assert.ok(r2.revealed.some((x) => x.kind === "scale") && !r2.revealed.some((x) => x.kind === "condition"));
});
t("package: shape (id, kuratorId, markdown fields), round trip, hash ignores ids and dates", () => {
  const c = perception(); const p = D.toPackage(c); assert.strictEqual(p.id, "dcc_x1"); assert.strictEqual(p.kuratorId, null); assert.deepStrictEqual(p.table[0], { dc: 10, markdown: "You hear a faint hum." }); assert.strictEqual(p.mode, "scale"); assert.ok(/^[0-9a-f]{40}$/.test(p.hash));
  const back = D.fromPackage({ ...p, kuratorId: "dcc_k9" }); assert.strictEqual(back.id, "dcc_x1"); assert.strictEqual(D.hashOf(back), p.hash);
  const moved = D.normalize({ ...c, id: "dcc_other", createdAt: "2020-01-01", table: c.table.map((r) => ({ ...r, id: "zzz" })) }); assert.strictEqual(D.hashOf(moved), p.hash);
  assert.notStrictEqual(D.hashOf({ ...c, name: "Other" }), p.hash);
  assert.strictEqual(D.fromPackage({ checkType: "nonsense" }), null); assert.strictEqual(D.fromPackage(null), null);
  assert.strictEqual(D.fromPackage({ kuratorId: "dcc_kk", checkType: "wisdom", conditions: [] }).id, "dcc_kk"); // a check that is new to Kodex adopts Kurator's id
});
t("a null mode hashes like the mode it works out to", () => { const a = D.normalize({ ...ladder(), mode: null }); assert.strictEqual(D.hashOf(a), D.hashOf(ladder())); });
t("ids in a document, description line and link", () => {
  const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }, { type: "dcCheck", attrs: { id: "dcc_a" } }, { type: "dcCheck", attrs: { id: "dcc_b" } }, { type: "dcCheck", attrs: { id: "dcc_a" } }] }] };
  assert.deepStrictEqual(D.checkIdsIn(doc), ["dcc_a", "dcc_b"]); assert.strictEqual(D.describe(perception()), "Perception · scale DC 10, 15"); assert.strictEqual(D.describe(ladder()), "Perception · pass/fail DC 14");
  assert.strictEqual(D.linkOf(perception()), "[DC check: Notice the hum](kodex-check:dcc_x1)"); assert.strictEqual(D.linkOf(D.normalize({ id: "dcc_z", checkType: "sleightOfHand" })), "[DC check: Sleight of Hand](kodex-check:dcc_z)");
  assert.ok(/^dcc_[a-z0-9]+$/.test(D.newId()));
});
t("sha1 matches Node's (incl. umlauts, emoji, long input)", () => {
  const c = require("crypto"); for (const x of ["", "abc", "Würfel – Probe 🎲", "x".repeat(1000), "a".repeat(55), "a".repeat(56), "a".repeat(64)]) assert.strictEqual(D.sha1(x), c.createHash("sha1").update(x).digest("hex"), x.slice(0, 10));
});
console.log(n + " passed");
