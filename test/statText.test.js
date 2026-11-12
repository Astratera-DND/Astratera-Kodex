/** Stat block from text: D&D Beyond (2014 + 2024), printed books, Kodex's own text/Markdown, one-line paste, old "Stats" sections. */
const assert = require("assert");
const T = require("../src/statText"); const S = require("../src/statblock");
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log("  ok   " + name); } catch (e) { console.log("  FAIL " + name + "\n       " + e.stack.split("\n").slice(0, 3).join("\n       ")); process.exitCode = 1; } };

const ZOMBIE = `[Zombie](https://www.dndbeyond.com/monsters/17077-zombie)
Medium Undead, Neutral Evil
Armor Class 8
Hit Points 22 (3d8 + 9)
Speed 20 ft.
STR
DEX
CON
INT
WIS
CHA
13 (+1)
6 (-2)
16 (+3)
3 (-4)
6 (-2)
5 (-3)
Saving Throws WIS +0
Damage Immunities Poison
Condition Immunities [Poisoned](https://www.dndbeyond.com/sources/basic-rules/appendix-a-conditions#Poisoned)
Senses [Darkvision](https://www.dndbeyond.com/sources/basic-rules/monsters#Darkvision) 60 ft., Passive Perception 8
Languages understands the languages it knew in life but can't speak
Challenge 1/4 (50 XP)
Proficiency Bonus +2
Traits
Undead Fortitude. If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the zombie drops to 1 hit point instead.
Actions
Slam. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) bludgeoning damage.`;

t("D&D Beyond zombie (each ability value on its own line)", () => {
  const r = T.parseStatText(ZOMBIE); const s = r.sb;
  assert.ok(r.ok, JSON.stringify(r.found)); assert.strictEqual(s.name, "Zombie"); assert.strictEqual(s.size, "Medium"); assert.strictEqual(s.type, "Undead"); assert.strictEqual(s.alignment, "Neutral Evil");
  assert.strictEqual(s.ac, 8); assert.strictEqual(s.hp, 22); assert.strictEqual(s.hpFormula, "3d8 + 9"); assert.strictEqual(s.speed, "20 ft.");
  assert.deepStrictEqual(s.abilities, { str: 13, dex: 6, con: 16, int: 3, wis: 6, cha: 5 });
  assert.strictEqual(s.cr, "1/4"); assert.strictEqual(s.immune, "Poison"); assert.strictEqual(s.condImmune, "Poisoned");
  assert.strictEqual(s.senses, "Darkvision 60 ft., Passive Perception 8"); assert.ok(s.languages.startsWith("understands"));
  assert.deepStrictEqual(s.saveProf, ["wis"]); // WIS +0 = -2 + PB 2
  assert.strictEqual(s.traits.length, 1); assert.strictEqual(s.traits[0].name, "Undead Fortitude"); assert.ok(s.traits[0].text.endsWith("instead."));
  assert.strictEqual(s.actions.length, 1); assert.strictEqual(s.actions[0].name, "Slam"); assert.ok(s.actions[0].text.startsWith("Melee Weapon Attack: +3"));
  assert.deepStrictEqual(r.warnings, []);
});
t("looksLikeStatBlock: yes for the zombie, no for prose", () => {
  assert.ok(T.looksLikeStatBlock(ZOMBIE)); assert.ok(!T.looksLikeStatBlock("The zombie shambles toward the party.\nIt hits for 4 damage. Armor Class matters little here.\nNobody cares about the hit points of a corpse really, do they?\nMore text.\nEven more text to pass the minimum."));
  assert.ok(!T.looksLikeStatBlock("short"));
});
t("2014 book layout: attributes in one row, traits without a heading", () => {
  const txt = `Goblin
Small humanoid (goblinoid), neutral evil
Armor Class 15 (leather armor, shield)
Hit Points 7 (2d6)
Speed 30 ft.
STR DEX CON INT WIS CHA
8 (-1) 14 (+2) 10 (+0) 10 (+0) 8 (-1) 8 (-1)
Skills Stealth +6
Senses darkvision 60 ft., passive Perception 9
Languages Common, Goblin
Challenge 1/4 (50 XP)
Nimble Escape. The goblin can take the Disengage or Hide action as a bonus action on each of its turns.
Actions
Scimitar. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
Shortbow. Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.`;
  const r = T.parseStatText(txt); const s = r.sb; assert.ok(r.ok, JSON.stringify(r.found));
  assert.strictEqual(s.size, "Small"); assert.strictEqual(s.type, "Humanoid"); assert.strictEqual(s.tags, "goblinoid"); assert.strictEqual(s.alignment, "Neutral Evil");
  assert.strictEqual(s.ac, 15); assert.strictEqual(s.acNote, "leather armor, shield"); assert.strictEqual(s.abilities.dex, 14); assert.strictEqual(s.skills, "Stealth +6");
  assert.strictEqual(s.traits.length, 1); assert.strictEqual(s.traits[0].name, "Nimble Escape"); assert.strictEqual(s.actions.length, 2); assert.strictEqual(s.actions[1].name, "Shortbow");
});
t("2024 layout: AC / Initiative on one line, HP, ability table with mod and save", () => {
  const txt = `Bandit Captain
Medium Humanoid (Any Race), Neutral
AC 15 Initiative +5 (15)
HP 52 (8d8 + 16)
Speed 30 ft.
Str 15 +2 +2
Dex 16 +3 +5
Con 14 +2 +2
Int 14 +2 +2
Wis 11 +0 +2
Cha 14 +2 +4
Skills Athletics +4, Deception +4
Senses Passive Perception 10
Languages Common plus one other language
CR 2 (XP 450; PB +2)
Actions
Multiattack. The bandit makes three attacks, using Scimitar or Pistol.
Scimitar. Melee Attack Roll: +5, reach 5 ft. Hit: 6 (1d6 + 3) Slashing damage.
Reactions
Parry. Trigger: The bandit is hit by a melee attack. Response: The bandit adds 2 to its AC.`;
  const r = T.parseStatText(txt); const s = r.sb; assert.ok(r.ok, JSON.stringify(r.found) + r.warnings);
  assert.strictEqual(s.ac, 15); assert.strictEqual(s.initiative, 5); assert.strictEqual(s.hp, 52); assert.strictEqual(s.cr, "2"); assert.strictEqual(s.abilities.str, 15);
  assert.deepStrictEqual(s.saveProf.sort(), ["dex", "wis", "cha"].sort()); assert.strictEqual(s.actions.length, 2); assert.strictEqual(s.reactions[0].name, "Parry"); assert.strictEqual(s.tags, "Any Race");
});
t("2024: combined Immunities line (damage; condition)", () => {
  const r = T.parseStatText(`Ghoul\nMedium Undead, Chaotic Evil\nAC 12 Initiative +2 (12)\nHP 22 (5d8)\nSpeed 30 ft.\nStr 13 +1 +1\nDex 15 +2 +2\nCon 10 +0 +0\nInt 7 -2 -2\nWis 10 +0 +0\nCha 6 -2 -2\nImmunities Poison; Charmed, Exhaustion, Poisoned\nCR 1 (XP 200; PB +2)`);
  assert.ok(r.ok); assert.strictEqual(r.sb.immune, "Poison"); assert.strictEqual(r.sb.condImmune, "Charmed, Exhaustion, Poisoned");
});
t("legendary actions: intro text and entries", () => {
  const r = T.parseStatText(`Wyrm\nHuge Dragon, Lawful Evil\nArmor Class 19\nHit Points 200 (16d12 + 96)\nSpeed 40 ft., fly 80 ft.\nSTR 23 (+6) DEX 10 (+0) CON 21 (+5) INT 14 (+2) WIS 11 (+0) CHA 19 (+4)\nChallenge 13 (10,000 XP)\nActions\nBite. Melee Weapon Attack: +11 to hit, reach 10 ft., one target. Hit: 17 (2d10 + 6) piercing damage.\nLegendary Actions\nThe wyrm can take 3 legendary actions, choosing from the options below.\nDetect. The wyrm makes a Wisdom (Perception) check.\nTail Attack. The wyrm makes a tail attack.`);
  assert.ok(r.ok, JSON.stringify(r.found)); assert.ok(r.sb.legendaryIntro.startsWith("The wyrm can take 3")); assert.strictEqual(r.sb.legendary.length, 2); assert.strictEqual(r.sb.legendary[1].name, "Tail Attack");
});
t("Kodex's own 'Copy as text' round trip", () => {
  const src = S.normalize({ name: "Marsh Hound", size: "Medium", type: "Beast", alignment: "Unaligned", ac: 13, hp: 30, hpFormula: "4d8 + 12", speed: "40 ft.", abilities: { str: 14, dex: 15, con: 16, int: 3, wis: 12, cha: 6 }, cr: "1", senses: "Passive Perception 13", saveProf: ["con"], traits: [{ name: "Keen Smell", text: "Advantage on Wisdom (Perception) checks that rely on smell." }], actions: [{ name: "Bite", text: "Melee Attack Roll: +4, reach 5 ft. Hit: 7 (1d8 + 2) Piercing damage." }] });
  const r = T.parseStatText(S.statBlockText(src)); assert.ok(r.ok, S.statBlockText(src) + JSON.stringify(r.found));
  for (const k of ["name", "size", "type", "ac", "hp", "cr", "speed"]) assert.strictEqual(r.sb[k], src[k], k);
  assert.deepStrictEqual(r.sb.abilities, src.abilities); assert.strictEqual(r.sb.traits[0].name, "Keen Smell"); assert.strictEqual(r.sb.actions[0].name, "Bite");
  const md = T.parseStatText(S.statBlockMarkdown(src)); assert.ok(md.ok, S.statBlockMarkdown(src)); assert.strictEqual(md.sb.name, "Marsh Hound"); assert.strictEqual(md.sb.hp, 30); assert.strictEqual(md.sb.actions.length, 1);
});
t("everything on one line (web copy without line breaks)", () => {
  const r = T.parseStatText(ZOMBIE.replace(/\n/g, " "));
  assert.ok(r.ok, JSON.stringify(r.found)); assert.strictEqual(r.sb.ac, 8); assert.strictEqual(r.sb.abilities.con, 16);
});
t("wrong saving throw gives a warning but keeps proficiency", () => {
  const r = T.parseStatText(ZOMBIE.replace("WIS +0", "WIS +7")); assert.deepStrictEqual(r.sb.saveProf, ["wis"]); assert.ok(r.warnings.some((w) => /WIS/.test(w)));
});
t("garbage is not ok and never throws", () => {
  for (const x of ["", null, undefined, "hello world", "Armor Class 12", 42]) { const r = T.parseStatText(x); assert.strictEqual(r.ok, false); assert.ok(r.sb && r.sb.abilities); }
});
t("name argument is used when the text has none", () => {
  const r = T.parseStatText(ZOMBIE.split("\n").slice(1).join("\n"), { name: "Rotter" }); assert.strictEqual(r.sb.name, "Rotter"); assert.ok(r.ok);
});
t("old Stats section (text) → stat block; others untouched", () => {
  const p = (s) => ({ type: "paragraph", content: [{ type: "text", text: s }] });
  const doc = { type: "doc", content: [
    { type: "toggle", attrs: { role: "stats" }, content: [p("Stats"), ...ZOMBIE.split("\n").map(p)] },
    { type: "toggle", attrs: { role: "stats" }, content: [p("Stats"), p("Tough guy, hits hard.")] },
    { type: "toggle", attrs: { role: "stats" }, content: [p("Stats"), { type: "statBlock", attrs: { data: S.villager() } }] },
    { type: "toggle", attrs: { role: "stats" }, content: [p("Stats")] },
    { type: "toggle", attrs: { role: "notes" }, content: [p("Notes"), p("AC 12")] },
  ] };
  const r = T.convertStatsDoc(doc, { title: "Z" });
  assert.deepStrictEqual(r.items.map((i) => i.status), ["converted", "unreadable", "has-block", "empty"]);
  assert.strictEqual(doc.content[0].content[1].type, "statBlock"); assert.strictEqual(doc.content[0].content[1].attrs.data.name, "Zombie"); assert.strictEqual(doc.content[0].content.length, 2);
  assert.strictEqual(doc.content[1].content.length, 2); assert.strictEqual(doc.content[1].content[1].type, "paragraph"); assert.strictEqual(doc.content[4].content[1].content[0].text, "AC 12");
  const dry = T.convertStatsDoc({ type: "doc", content: [{ type: "toggle", attrs: { role: "stats" }, content: [p("Stats"), ...ZOMBIE.split("\n").map(p)] }] }, { apply: false });
  assert.strictEqual(dry.items[0].status, "converted"); assert.strictEqual(dry.doc.content[0].content[1].type, "paragraph");
});
console.log(n + " passed");
