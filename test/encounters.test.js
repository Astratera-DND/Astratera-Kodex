const assert = require("assert"); const E = require("../src/encounters"); const P = require("../src/statPresets");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const d = (k) => E.diceFor(k);
ok(d(0).kind === "none" && d(1).kind === "none" && d(1).rows.length === 1, "0 and 1 encounters need no die");
for (const k of [4, 6, 8, 10, 12, 20, 100]) ok(d(k).kind === "exact" && d(k).label === "d" + k, k + " -> exact d" + k);
ok(d(2).label === "d4" && d(2).kind === "group" && E.rangeText(d(2).rows[0]) === "1–2" && E.rangeText(d(2).rows[1]) === "3–4", "2 -> d4 split");
ok(d(3).label === "d6" && d(3).kind === "group" && E.rangeText(d(3).rows[2]) === "5–6", "3 -> d6 split");
ok(d(5).label === "d10" && E.rangeText(d(5).rows[4]) === "9–10", "5 -> d10 split");
ok(d(7).label === "d8" && d(7).kind === "reroll" && d(7).note === "Reroll 8", "7 -> d8, reroll 8");
ok(d(9).label === "d10" && d(9).note === "Reroll 10", "9 -> d10");
ok(d(11).label === "d12" && d(15).label === "d20" && d(15).note === "Reroll 16–20", "11, 15");
ok(d(25).label === "d100" && d(25).kind === "group" && E.rangeText(d(25).rows[0]) === "1–4", "25 -> d100 split");
// every row range covers the die without overlaps; rerolls only above n
for (let k = 2; k <= 100; k++) { const x = d(k); const seen = new Set(); for (const r of x.rows) for (let v = r.from; v <= r.to; v++) { ok(!seen.has(v), "no overlap " + k); seen.add(v); } ok(seen.size <= x.die && Math.max(...seen) <= x.die, "inside the die " + k); if (x.kind !== "reroll") ok(seen.size === x.die, "whole die used " + k); }
// rolling
let seq = [0.99, 0.99, 0.5]; const rng = () => seq.shift(); const r7 = E.rollIndex(d(7), rng); ok(r7.index === 5 && r7.roll === 5, "d8 roll of 8 is repeated: " + JSON.stringify(r7));
ok(E.rollIndex(d(1)).index === 1 && E.rollIndex(d(0)) === null, "single / none");
const counts = {}; for (let i = 0; i < 3000; i++) { const r = E.rollIndex(d(3)); counts[r.index] = (counts[r.index] || 0) + 1; } ok([1, 2, 3].every((k) => counts[k] > 800), "rolls spread over all indexes");
// battles
const ogre = P.presetData("ogre"), wolf = P.presetData("wolf");
const b = E.normBattle({ party: { size: 4, level: 3 }, creatures: [{ name: "Ogre", count: 1, sb: ogre }, { name: "Wolf", count: 3, sb: wolf }] });
const s = E.battleStats(b); ok(s.creatures === 4 && s.xp === 450 + 3 * 50, "XP of 1 ogre (CR 2 = 450) and 3 wolves (CR 1/4 = 50 each): " + s.xp);
ok(s.budget.low === 600 && s.budget.moderate === 900 && s.budget.high === 1600, "level 3 x4 budget " + JSON.stringify(s.budget)); ok(s.tier === "Low", "600 XP is Low: " + s.tier);
ok(E.battleStats({ party: { size: 4, level: 3 }, creatures: [{ name: "Owlbear", count: 1, sb: P.presetData("owlbear") }] }).tier === "Moderate", "an owlbear (700 XP) is Moderate for four level-3 characters");
ok(E.battleStats({ party: { size: 4, level: 3 }, creatures: [{ name: "Troll", count: 2, sb: P.presetData("troll") }] }).tier === "Over budget", "two trolls are far over budget at level 3");
ok(E.battleStats({ party: { size: 1, level: 1 }, creatures: [{ name: "Ogre", count: 1, sb: ogre }] }).tier === "Over budget", "too strong");
ok(E.battleLine(E.battleStats(null)) === "No creatures yet", "empty battle");
ok(E.normBattle({ party: { size: 99, level: 99 } }).party.size === 12 && E.normBattle({}).party.level === 3, "party limits");
ok(E.BUDGET.length === 20, "20 levels");
// documents
ok(E.battleOf(E.battleDoc(b)).creatures.length === 2 && E.battleOf({ type: "doc", content: [] }) === null, "battle in a doc");
ok(E.setOf(E.setDoc({ ids: ["a", "b", "a"] })).ids.join() === "a,b", "set dedups ids");
ok(E.battleSummary(E.battleDoc(b)).xp === 600, "summary for the index");
ok(E.sectionsDoc([{ role: "hooks", title: "Hooks" }]).content[0].attrs.role === "hooks", "section toggles");
// route of a collection
const rt = E.normSet({ ids: ["a"], route: { from: { pageId: "p1", text: "Karthy" }, to: "Dura", via: [{ text: "Old Mill" }, null, "", { pageId: "p2", text: "Ford" }], note: " 3 days " } }).route;
ok(rt.from.pageId === "p1" && rt.to.text === "Dura" && rt.to.pageId === null && rt.via.length === 2 && rt.note === "3 days", "route is normalised: " + JSON.stringify(rt));
ok(E.routeLine(rt) === "Karthy → Old Mill → Ford → Dura", "route line: " + E.routeLine(rt));
ok(E.routeLine(rt, (id) => (id === "p1" ? "Karthy Prime" : null)).startsWith("Karthy Prime → "), "route line uses the live title");
ok(E.routeLine({ to: "Dura" }) === "→ Dura" && E.routeLine({ from: "Karthy" }) === "Karthy →" && E.routeLine({}) === "", "half routes");
ok(E.routePlaceIds(rt).join() === "p1,p2", "place ids of the route");
ok(!("route" in E.normSet({ ids: [], route: { from: null, note: " " } })), "an empty route is not stored");
// default fields
ok(E.fieldsFor({}).length === 3 && E.fieldsFor({}).find((f) => f.name === "Environment").multi === true, "default fields");
ok(E.fieldsFor({ encounterFields: [] }).length === 0 && E.fieldsFor({ encounterFields: [{ name: "Mood", options: ["a", "a", " b "] }] })[0].options.join() === "a,b", "own fields (also an empty list); options are cleaned");
ok(E.parseFields(E.fieldsText(E.DEFAULT_FIELDS)).length === 3 && E.fieldsText(E.parseFields(E.fieldsText(E.DEFAULT_FIELDS))) === E.fieldsText(E.DEFAULT_FIELDS), "fields text round-trips");
const env = E.DEFAULT_FIELDS[0], dg = E.DEFAULT_FIELDS[1];
let pr = E.withField([{ name: "Other", type: "text", value: "x" }], env, ["Road", "Forest"]); pr = E.withField(pr, dg, ["Hard"]);
ok(pr.length === 3 && E.fieldValue({ props: pr }, "Environment").join() === "Road,Forest" && E.fieldValue({ props: pr }, "Danger").join() === "Hard" && pr.find((x) => x.name === "Environment").type === "multi_select", "fields are written as page props");
ok(E.withField(pr, env, []).length === 2 && E.fieldValue({ props: E.withField(pr, env, []) }, "Other").join() === "x", "an empty list removes the prop, others stay");
// ---- run mode
{
  const SBm = require("../src/statblock.js"); const g = SBm.blank(); g.name = "Goblin"; g.hp = 7; g.ac = 15;
  const bt = { creatures: [{ name: "Goblin", count: 3, sb: g }, { name: "Blank" }] };
  let r = E.startRun(bt, () => 0.5);
  ok(r.combatants.length === 4 && r.combatants.filter((c) => c.name.startsWith("Goblin ")).length === 3 && r.combatants[0].hp === 7 && r.combatants[0].max === 7 && r.combatants[0].ac === 15 && r.round === 1 && r.turn === 0, "startRun: one combatant per creature, numbered, HP / AC from the stat block");
  ok(E.normBattle({ ...bt, run: r }).run.combatants.length === 4 && !E.normBattle(bt).run && E.normBattle({ run: { combatants: "x" } }).run === undefined, "the run state is kept by normBattle, garbage is dropped");
  { let k = 0; const seq = [0.9, 0.1, 0.5]; const r2 = E.startRun({ creatures: [{ name: "A", count: 3, sb: g }] }, () => seq[k++ % 3]); ok(r2.turn === 0 && r2.combatants[0].init >= r2.combatants[1].init, "the highest initiative starts the fight (turn 0)"); }
  r = E.addCombatant(r, { name: "Aria", side: "pc", init: 30, hp: 20, max: 20 }); ok(r.combatants[0].name === "Aria" && r.combatants[0].side === "pc", "added combatants are sorted by initiative");
  const aria = r.combatants[0]; let c = E.applyHp({ ...aria, temp: 3 }, 5); ok(c.temp === 0 && c.hp === 18, "damage eats temporary HP first");
  ok(E.applyHp(c, -99).hp === 20 && E.applyHp(c, 99).hp === 0, "healing stops at max HP, damage at 0");
  ok(E.isDown({ max: 7, hp: 0 }) && !E.isDown({ max: 0, hp: 0 }), "untracked combatants are never down");
  r = E.normRun({ round: 1, turn: 0, combatants: [{ name: "A", init: 10, max: 5, hp: 5, side: "foe" }, { name: "B", init: 5, max: 5, hp: 0, side: "foe" }, { name: "C", init: 1, max: 5, hp: 5, side: "foe" }] });
  r = E.nextTurn(r); ok(r.turn === 2 && r.round === 1, "nextTurn skips defeated foes"); r = E.nextTurn(r); ok(r.turn === 0 && r.round === 2, "nextTurn wraps into the next round");
  r = E.prevTurn(r); ok(r.turn === 2 && r.round === 1, "prevTurn goes back a round");
  r = E.normRun({ round: 1, turn: 0, combatants: [{ name: "P", side: "pc", init: 9, max: 10, hp: 0 }, { name: "F", init: 5, max: 5, hp: 5 }] }); ok(E.nextTurn(r).turn === 1 && E.nextTurn(E.nextTurn(r)).turn === 0, "a downed player character keeps its turn (death saves)");
  r = E.removeCombatant(E.addCombatant(r, { name: "X", init: 1 }), r.combatants[0].id); ok(r.combatants.length === 2 && r.turn === 0, "removing a combatant keeps the turn pointer valid");
  ok(/Round 1/.test(E.runLine(r)), "runLine");
}
console.log(n + " encounter checks passed");
