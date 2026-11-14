const assert = require("assert"); const SB = require("../src/statblock"); const P = require("../src/statPresets");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
ok(P.PRESETS.length >= 30, "at least 30 presets");
ok(new Set(P.PRESETS.map((p) => p.id)).size === P.PRESETS.length, "unique ids");
for (const { id, group, data: d } of P.PRESETS) {
  ok(P.GROUPS.includes(group), id + " group");
  ok(JSON.stringify(SB.normalize(d)) === JSON.stringify(d), id + " is normalised");
  ok(SB.CR_LIST.includes(d.cr), id + " CR");
  ok(SB.SIZES.includes(d.size) && SB.TYPES.includes(d.type), id + " size/type");
  ok(d.name && d.ac > 0 && d.hp > 0, id + " name/ac/hp");
  const m = /^(\d+)d(\d+)(?: ([+−]) (\d+))?$/.exec(d.hpFormula); ok(m, id + " hp formula " + d.hpFormula);
  const avg = Math.floor(Number(m[1]) * (Number(m[2]) + 1) / 2) + (m[3] ? (m[3] === "+" ? 1 : -1) * Number(m[4]) : 0); ok(avg === d.hp, id + " hp " + d.hp + " = " + avg);
  ok(/Passive Perception \d+/.test(d.senses), id + " senses");
  ok(d.actions.length > 0, id + " has actions");
  // every attack roll bonus is either ability mod + PB or a known fixed value (parry etc. are no attack rolls)
  for (const a of d.actions) { const r = /Attack Roll: \+(\d+)/.exec(a.text); if (!r) continue; const best = Math.max(...SB.ABILITIES.map((k) => SB.abilityMod(d.abilities[k]))) + SB.profBonus(d.cr); ok(Number(r[1]) <= best + 1 && Number(r[1]) >= SB.profBonus(d.cr) - 2, id + " " + a.name + " bonus +" + r[1] + " vs " + best); }
  ok(SB.toKurator(d) && SB.statBlockText(d).includes(d.name), id + " exports");
  ok(P.blurb(P.preset(id)).includes("CR " + d.cr), id + " blurb");
}
const g = P.preset("guard").data; ok(g.ac === 16 && g.hp === 11 && g.cr === "1/8", "Guard has the SRD numbers");
const w = P.preset("wolf").data; ok(w.speed === "40 ft." && w.actions[0].text.includes("Prone"), "Wolf bite knocks prone");
ok(P.presetData("ogre") !== P.presetData("ogre"), "copies are independent");
ok(P.preset("nope") === null && P.presetData("nope") === null, "unknown id");
const dagger = P.preset("bandit-captain").data.actions.find((a) => a.name === "Dagger"); ok(/^Melee or Ranged Attack Roll: \+5, reach 5 ft\. or range 20\/60 ft\./.test(dagger.text), "thrown weapons read 'Melee or Ranged': " + dagger.text);
console.log(n + " stat preset checks passed");

// licence: every preset says where it comes from; only the sci-fi group is original, and the SRD attribution text exists
ok(P.PRESETS.every((p) => (p.group === "Sci-fi") === (p.source === "original")), "sources: Sci-fi = original, the rest = srd");
ok(/System Reference Document 5\.2/.test(P.ATTRIBUTION) && /creativecommons\.org\/licenses\/by\/4\.0/.test(P.ATTRIBUTION), "the attribution text is there");
ok(P.SRD_NAMES.length === 27 || P.SRD_NAMES.length > 20, "SRD presets are listed");
