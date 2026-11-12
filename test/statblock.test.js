/** Stat block module: maths, defaults, attack helper, text forms, properties import, document helpers, index + search integration. */
const assert = require("assert"); const fs = require("fs"); const os = require("os"); const path = require("path");
const S = require("../src/statblock"); const { docText } = require("../src/docText"); const { Workspace } = require("../src/store");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.message); process.exitCode = 1; } };

t("ability modifiers", () => { assert.deepStrictEqual([1, 8, 9, 10, 11, 12, 15, 20, 30].map(S.abilityMod), [-5, -1, -1, 0, 0, 1, 2, 5, 10]); });
t("signed uses a real minus", () => assert.strictEqual(S.signed(-2), "−2") && assert.strictEqual(S.signed(3), "+3"));
t("CR table: XP and proficiency bonus", () => { assert.strictEqual(S.crXp("1/8"), 25); assert.strictEqual(S.profBonus("5"), 3); assert.strictEqual(S.profBonus("17"), 6); assert.strictEqual(S.crXp("30"), 155000); assert.strictEqual(S.profBonus("0"), 2); });
t("CR is read from numbers and text", () => { assert.strictEqual(S.normCr(0.125), "1/8"); assert.strictEqual(S.normCr("0,5"), "1/2"); assert.strictEqual(S.normCr(3), "3"); assert.strictEqual(S.normCr("banana"), "0"); assert.strictEqual(S.crNumber("1/4"), 0.25); });
t("dice averages", () => { assert.strictEqual(S.diceAvg("1d8"), 4); assert.strictEqual(S.diceAvg("2d8 + 2"), 11); assert.strictEqual(S.diceAvg("1d6-1"), 2); assert.strictEqual(S.diceAvg("7"), 7); assert.strictEqual(S.diceAvg("3d6"), 10); assert.strictEqual(S.diceAvg("abc"), null); assert.strictEqual(S.diceAvg(""), null); });
t("the default is the 2024 Villager", () => {
  const v = S.villager(); assert.strictEqual(v.name, "Villager"); assert.strictEqual(v.ac, 10); assert.strictEqual(v.hp, 4); assert.strictEqual(v.hpFormula, "1d8"); assert.strictEqual(v.cr, "0");
  assert.strictEqual(S.initiativeOf(v), 0); assert.strictEqual(v.actions[0].name, "Unarmed Strike"); assert.ok(S.statBlockText(v).includes("Passive Perception 10"));
});
t("normalize repairs broken input and never throws", () => {
  for (const bad of [null, undefined, 5, "x", [], { abilities: "no", actions: "no", cr: {}, ac: "abc" }]) { const x = S.normalize(bad); assert.strictEqual(x.v, 1); assert.strictEqual(x.ac, 10); assert.ok(Array.isArray(x.actions)); assert.strictEqual(x.abilities.str, 10); }
  const x = S.normalize({ abilities: { str: 99, dex: -4 }, saveProf: ["con", "luck"], actions: [{ name: "A", text: "b" }, null, 5] });
  assert.strictEqual(x.abilities.str, 30); assert.strictEqual(x.abilities.dex, 1); assert.deepStrictEqual(x.saveProf, ["con"]); assert.strictEqual(x.actions.length, 1);
});
t("saves add the proficiency bonus only when proficient", () => {
  const sb = S.normalize({ abilities: { con: 14, wis: 12 }, saveProf: ["con"], cr: "5" });
  const c = S.abilityLine(sb, "con"), w = S.abilityLine(sb, "wis"); assert.strictEqual(c.mod, 2); assert.strictEqual(c.save, 5); assert.strictEqual(w.save, 1);
});
t("initiative: from DEX unless overridden", () => { assert.strictEqual(S.initiativeOf(S.normalize({ abilities: { dex: 14 } })), 2); assert.strictEqual(S.initiativeOf(S.normalize({ abilities: { dex: 14 }, initiative: 6 })), 6); assert.strictEqual(S.initiativeOf(S.normalize({ initiative: 0 })), 0); });
t("attack helper writes the 2024 wording with the right numbers", () => {
  const sb = S.normalize({ abilities: { str: 14, dex: 16 }, cr: "1" }); // PB +2
  const m = S.attackEntry(sb, { name: "Scimitar", kind: "melee", ability: "str", dice: "1d6", type: "Slashing" });
  assert.strictEqual(m.name, "Scimitar"); assert.strictEqual(m.text, "Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage.");
  const r = S.attackEntry(sb, { name: "Shortbow", kind: "ranged", dice: "1d6", type: "Piercing", range: "80/320" });
  assert.strictEqual(r.text, "Ranged Attack Roll: +5, range 80/320 ft. Hit: 6 (1d6 + 3) Piercing damage.");
  const z = S.attackEntry(S.villager(), { kind: "melee", dice: "1", type: "Bludgeoning" }); assert.ok(z.text.startsWith("Melee Attack Roll: +2, reach 5 ft. Hit: 1 (1) Bludgeoning"), z.text);
});
t("text and markdown forms contain the essentials", () => {
  const sb = S.normalize({ name: "Bandit", size: "Medium", type: "Humanoid", tags: "Any", alignment: "Neutral", ac: 12, hp: 11, hpFormula: "2d8 + 2", speed: "30 ft.", abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 }, cr: "1/8", senses: "Passive Perception 10", actions: [S.entry("Scimitar", "Melee Attack Roll: +3")], legendary: [S.entry("Dash", "Moves.")], legendaryIntro: "Three per round." });
  const txt = S.statBlockText(sb), md = S.statBlockMarkdown(sb);
  for (const need of ["Bandit", "Medium Humanoid (Any), Neutral", "AC 12", "HP 11 (2d8 + 2)", "CR 1/8 (XP 25; PB +2)", "Scimitar. Melee Attack Roll: +3", "Three per round."]) assert.ok(txt.includes(need), "text lacks " + need + "\n" + txt);
  assert.ok(md.startsWith("## Bandit") && md.includes("***Scimitar.***") && md.includes("| DEX | 12 | +1 | +1 |") && md.includes("### Legendary Actions"));
});
t("docText includes stat block text, so search finds it", () => assert.ok(docText({ type: "doc", content: [{ type: "statBlock", attrs: { data: { name: "Gutter Goblin", actions: [{ name: "Stab", text: "sharp" }] } } }] }).includes("Gutter Goblin")));
t("findStatBlocks and statSummary", () => {
  const doc = { type: "doc", content: [{ type: "toggle", content: [{ type: "paragraph" }, { type: "statBlock", attrs: { data: { name: "A", ac: 15, hp: 30, cr: 2 } } }] }, { type: "statBlock", attrs: { data: { name: "B" } } }, { type: "statBlock", attrs: { data: null } }] };
  assert.deepStrictEqual(S.findStatBlocks(doc).map((x) => x.name), ["A", "B"]); assert.deepStrictEqual(S.statSummary(doc), { name: "A", cr: "2", hp: 30, ac: 15 }); assert.strictEqual(S.statSummary({ type: "doc", content: [] }), null);
});
t("fromProps turns the old Notion columns into a draft", () => {
  const d = S.fromProps({ title: "Dockside Scavengers", props: [{ name: "D&D", type: "text", value: "Bandit" }, { name: "CR", type: "number", value: 0.125 }, { name: "HP", type: "number", value: 11 }, { name: "AC", type: "number", value: 11 }, { name: "Speed", type: "text", value: "35" }, { name: "Actions", type: "text", value: "Scimitar. Melee Attack Roll: , reach 5 ft." }, { name: "Feats", type: "text", value: "Flees under 4 HP" }, { name: "+ Attack", type: "number", value: 1 }, { name: "Schaden", type: "text", value: "1d4+1" }] });
  assert.strictEqual(d.name, "Dockside Scavengers"); assert.strictEqual(d.cr, "1/8"); assert.strictEqual(d.hp, 11); assert.strictEqual(d.ac, 11); assert.strictEqual(d.speed, "35 ft.");
  assert.ok(d.note.includes("Based on: Bandit") && d.note.includes("+1")); assert.ok(d.actions[0].text.includes("Scimitar")); assert.ok(d.traits[0].text.includes("Flees"));
  assert.strictEqual(S.fromProps({ title: "x", props: [{ name: "Tags", value: "a" }] }), null); assert.strictEqual(S.fromProps({ title: "x" }), null);
});
t("the page index carries a stat summary (and an old index is rebuilt)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-stat-")); const ws = new Workspace(dir).init();
  ws.savePage({ id: "g", title: "Goblin", kind: "page", type: "monster", doc: { type: "doc", content: [{ type: "statBlock", attrs: { data: { name: "Goblin", ac: 15, hp: 7, cr: "1/4" } } }] } });
  ws.savePage({ id: "p", title: "Plain", kind: "page", type: "page", doc: { type: "doc", content: [{ type: "paragraph" }] } });
  assert.deepStrictEqual(ws.index().get("g").stat, { name: "Goblin", cr: "1/4", hp: 7, ac: 15 }); assert.strictEqual(ws.index().get("p").stat, null);
  assert.ok(ws.textOf("g", docText).includes("goblin")); fs.writeFileSync(path.join(dir, "index.version"), "4");
  const ws2 = new Workspace(dir); assert.deepStrictEqual(ws2.index().get("g").stat.cr, "1/4");
});
const KUR = { size: "Small", creatureType: "Humanoid", alignment: "Neutral", ac: 15, hp: 9, hpDice: "1d8", speed: "30 ft.", abilities: { str: 8, dex: 20, con: 12, int: 15, wis: 10, cha: 13 }, saveProf: { str: false, dex: false, con: false, int: false, wis: false, cha: false }, skills: {}, skillOverrides: {}, passivePerceptionOverride: null, passiveInsightOverride: null, senses: "", languages: "Common, Driftfolk, Patchling, Thieves Cant", cr: "0", gear: "Basaltklinge, Magnetpistole", traits: "Tools, Thieves Tools, Tinkers Tools, ", actions: "Club. Melee Attack Roll: +2, reach 5 ft. Hit: 2 (1d4) Bludgeoning damage." };
t("Kurator's stat block (a real NPC) is read: name, abilities, one action with a name, one nameless trait", () => {
  const sb = S.fromKurator({ name: "Rhex Calder", characterCard: { statblock: KUR } });
  assert.strictEqual(sb.name, "Rhex Calder"); assert.strictEqual(sb.abilities.dex, 20); assert.strictEqual(sb.hpFormula, "1d8"); assert.strictEqual(sb.type, "Humanoid"); assert.strictEqual(sb.size, "Small");
  assert.deepStrictEqual(sb.actions, [{ name: "Club", text: "Melee Attack Roll: +2, reach 5 ft. Hit: 2 (1d4) Bludgeoning damage." }]); assert.deepStrictEqual(sb.traits, [{ name: "", text: "Tools, Thieves Tools, Tinkers Tools" }]);
});
t("exporting that stat block gives Kurator's format back, key for key", () => {
  const out = S.toKurator(S.fromKurator(KUR)); assert.deepStrictEqual(Object.keys(out), Object.keys(KUR));
  assert.deepStrictEqual({ ...out, traits: out.traits.trim() }, { ...KUR, traits: KUR.traits.trim().replace(/,$/, "") });
});
t("export: our extra parts are folded into the two texts, nothing is dropped", () => {
  const sb = S.normalize({ name: "Ogre Boss", tags: "Giant", saveProf: ["str", "con"], resist: "Fire", skills: "Intimidation +4", bonusActions: [S.entry("Rage", "Gains advantage.")], reactions: [S.entry("Parry", "Adds 2 to AC.")], legendary: [S.entry("Slam", "Moves.")], legendaryIntro: "Three per round." });
  const k = S.toKurator(sb); assert.strictEqual(k.creatureType, "Humanoid (Giant)"); assert.deepStrictEqual([k.saveProf.str, k.saveProf.con, k.saveProf.dex], [true, true, false]);
  assert.deepStrictEqual(k.skills, { Intimidation: 2 }); assert.ok(!k.traits.includes("Skills:")); for (const need of ["Damage Resistances: Fire"]) assert.ok(k.traits.includes(need), need);
  for (const need of ["Bonus Actions:", "Rage. Gains advantage.", "Reactions:", "Parry. Adds 2 to AC.", "Legendary Actions:", "Three per round.", "Slam. Moves."]) assert.ok(k.actions.includes(need), need);
  assert.strictEqual(S.fromKurator(k).creatureType, undefined); assert.strictEqual(S.fromKurator(k).tags, "Giant");
});
t("skills: proficiency level when the bonus matches the calculation, override otherwise, unknown ones stay in the traits; and back", () => {
  const sb = S.normalize({ cr: "1/2", abilities: { str: 10, dex: 14, con: 12, int: 13, wis: 12, cha: 9 }, skills: "Perception +3, Stealth +6, Insight +9, Basket Weaving +2" }); const k = S.toKurator(sb);
  assert.deepStrictEqual(k.skills, { Perception: 1, Stealth: 2 }); assert.deepStrictEqual(k.skillOverrides, { Insight: 9 }); assert.ok(k.traits.includes("Skills: Basket Weaving +2"));
  assert.strictEqual(S.fromKurator(k).skills, "Insight +9, Perception +3, Stealth +6");
  assert.deepStrictEqual(S.skillsToKurator("sleight of hand +4, Stealth \u22122", { dex: 14 }, "1"), { skills: { "Sleight of Hand": 1 }, skillOverrides: { Stealth: -2 }, rest: [] });
});
t("fromKurator accepts the bare statblock, and nonsense gives null", () => { assert.strictEqual(S.fromKurator(KUR).ac, 15); assert.strictEqual(S.fromKurator(null), null); assert.strictEqual(S.fromKurator("x"), null); assert.doesNotThrow(() => S.fromKurator({ characterCard: { statblock: {} } })); });
t("propsSummary: stats from properties (imported bestiary pages)", () => { const ps = S.propsSummary({ title: "Gnoll", props: [{ name: "AC", value: 15 }, { name: "HP", value: 22 }, { name: "CR", value: "1" }] }); assert.ok(ps && ps.props === true && ps.hp === 22 && ps.ac === 15 && ps.cr === "1" && ps.name === "Gnoll"); assert.strictEqual(S.propsSummary({ title: "x", props: [{ name: "Mood", value: "a" }] }), null); });
console.log(n + " stat block checks passed");
