/**
 * Stat blocks (D&D 2024 layout). One data shape, shared by the editor, the store (search text, index) and the future Kurator export.
 * CommonJS like schema.js. Everything here is pure: no DOM, no files.
 *
 *   {
 *     v: 1, ruleset: "2024",
 *     name, size, type, tags, alignment,            // "Medium", "Humanoid", "(Any)", "Neutral"
 *     ac, acNote, initiative (null = from DEX), hp, hpFormula, speed,
 *     abilities: { str, dex, con, int, wis, cha },  // scores
 *     saveProf: ["con", ...],                       // saves with proficiency (+ proficiency bonus)
 *     skills, resist, vulnerable, immune, condImmune, senses, languages, gear,   // free text
 *     cr: "1/8", note,
 *     traits, actions, bonusActions, reactions, legendary: [{ name, text }], legendaryIntro
 *   }
 */

const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const ABILITY_NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const GROUPS = [["traits", "Traits"], ["actions", "Actions"], ["bonusActions", "Bonus Actions"], ["reactions", "Reactions"], ["legendary", "Legendary Actions"]];
const SIZES = ["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"];
const TYPES = ["Aberration", "Beast", "Celestial", "Construct", "Dragon", "Elemental", "Fey", "Fiend", "Giant", "Humanoid", "Monstrosity", "Ooze", "Plant", "Undead"];

// challenge rating -> [XP, proficiency bonus]
const CR_TABLE = {
  "0": [0, 2], "1/8": [25, 2], "1/4": [50, 2], "1/2": [100, 2], "1": [200, 2], "2": [450, 2], "3": [700, 2], "4": [1100, 2], "5": [1800, 3], "6": [2300, 3], "7": [2900, 3], "8": [3900, 3], "9": [5000, 4], "10": [5900, 4],
  "11": [7200, 4], "12": [8400, 4], "13": [10000, 5], "14": [11500, 5], "15": [13000, 5], "16": [15000, 5], "17": [18000, 6], "18": [20000, 6], "19": [22000, 6], "20": [25000, 6], "21": [33000, 7], "22": [41000, 7],
  "23": [50000, 7], "24": [62000, 7], "25": [75000, 8], "26": [90000, 8], "27": [105000, 8], "28": [120000, 8], "29": [135000, 9], "30": [155000, 9],
};
const CR_LIST = Object.keys(CR_TABLE);

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const int = (v, d = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : d; };
const str = (v) => (v == null ? "" : String(v));

/** "0.125" / 0.125 / "1/8" / "1" -> "1/8" / "1"; anything unknown -> "0". */
function normCr(v) {
  const s = str(v).trim().replace(",", ".");
  if (CR_TABLE[s]) return s;
  const n = Number(s);
  if (Number.isFinite(n)) { if (n === 0.125) return "1/8"; if (n === 0.25) return "1/4"; if (n === 0.5) return "1/2"; if (Number.isInteger(n) && CR_TABLE[String(n)]) return String(n); }
  return "0";
}
const crNumber = (cr) => { const s = normCr(cr); if (s.includes("/")) { const [a, b] = s.split("/"); return Number(a) / Number(b); } return Number(s); };
const crXp = (cr) => CR_TABLE[normCr(cr)][0];
const profBonus = (cr) => CR_TABLE[normCr(cr)][1];

const abilityMod = (score) => Math.floor((int(score, 10) - 10) / 2);
const signed = (n) => (n >= 0 ? "+" : "−") + Math.abs(n);

/** Modifier and saving throw of an ability, as numbers. */
function abilityLine(sb, key) {
  const mod = abilityMod(sb.abilities[key]); const prof = (sb.saveProf || []).includes(key);
  return { key, score: int(sb.abilities[key], 10), mod, save: mod + (prof ? profBonus(sb.cr) : 0), prof };
}
const initiativeOf = (sb) => (sb.initiative == null || sb.initiative === "" ? abilityMod(sb.abilities.dex) : int(sb.initiative));

/** Average of a dice expression like "2d8 + 2", "1d6", "3d4-1", "12". Returns null when it cannot be read. */
function diceAvg(expr) {
  const s = str(expr).replace(/\s+/g, "").replace(/−/g, "-"); if (!s) return null;
  if (!/^[+-]?(\d+d\d+|\d+)([+-](\d+d\d+|\d+))*$/.test(s)) return null;
  let total = 0;
  for (const m of s.matchAll(/([+-]?)(\d+)(?:d(\d+))?/g)) {
    const sign = m[1] === "-" ? -1 : 1; const a = Number(m[2]);
    total += sign * (m[3] ? a * (Number(m[3]) + 1) / 2 : a);
  }
  return Math.floor(total);
}

const entry = (name = "", text = "") => ({ name: str(name), text: str(text) });
const entries = (l) => (Array.isArray(l) ? l.filter((e) => e && typeof e === "object").map((e) => entry(e.name, e.text)) : []);

/** The default stat block: a plain villager (AC 10, a handful of hit points, challenge 0). */
function villager() {
  return normalize({
    name: "Villager", size: "Medium", type: "Humanoid", tags: "Any", alignment: "Neutral",
    ac: 10, hp: 4, hpFormula: "1d8", speed: "30 ft.",
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    senses: "Passive Perception 10", languages: "Common plus one other language", cr: "0",
    actions: [entry("Unarmed Strike", "Melee Attack Roll: +2, reach 5 ft. Hit: 1 Bludgeoning damage.")],
  });
}

/** A fully empty creature, for starting from scratch. */
function blank() {
  return normalize({ name: "New creature", size: "Medium", type: "Humanoid", alignment: "Unaligned", ac: 10, hp: 1, hpFormula: "", speed: "30 ft.", senses: "Passive Perception 10", cr: "0" });
}

/** Make anything (old data, a half-filled form, JSON from outside) into a complete stat block. Never throws. */
function normalize(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const ab = r.abilities && typeof r.abilities === "object" ? r.abilities : {};
  const abilities = {}; for (const k of ABILITIES) abilities[k] = clamp(int(ab[k], 10), 1, 30);
  return {
    v: 1, ruleset: "2024",
    name: str(r.name), size: str(r.size) || "Medium", type: str(r.type) || "Humanoid", tags: str(r.tags), alignment: str(r.alignment),
    ac: clamp(int(r.ac, 10), 0, 40), acNote: str(r.acNote),
    initiative: r.initiative == null || r.initiative === "" ? null : int(r.initiative),
    hp: clamp(int(r.hp, 1), 0, 100000), hpFormula: str(r.hpFormula), speed: str(r.speed),
    abilities, saveProf: ABILITIES.filter((k) => Array.isArray(r.saveProf) && r.saveProf.includes(k)),
    skills: str(r.skills), resist: str(r.resist), vulnerable: str(r.vulnerable), immune: str(r.immune), condImmune: str(r.condImmune),
    senses: str(r.senses), languages: str(r.languages), gear: str(r.gear),
    cr: normCr(r.cr), note: str(r.note),
    traits: entries(r.traits), actions: entries(r.actions), bonusActions: entries(r.bonusActions), reactions: entries(r.reactions),
    legendary: entries(r.legendary), legendaryIntro: str(r.legendaryIntro),
  };
}

/** "Medium Humanoid (Any), Neutral" */
function subtitle(sb) {
  const t = sb.size + " " + sb.type + (sb.tags ? " (" + sb.tags.replace(/^\(|\)$/g, "") + ")" : "");
  return sb.alignment ? t + ", " + sb.alignment : t;
}

/** Structured lines for drawing a card (the UI) and for the text/markdown forms. */
function lines(sb) {
  const s = normalize(sb); const out = [];
  out.push({ k: "AC", v: String(s.ac) + (s.acNote ? " (" + s.acNote + ")" : "") });
  const init = initiativeOf(s); out.push({ k: "Initiative", v: signed(init) + " (" + (10 + init) + ")" });
  out.push({ k: "HP", v: String(s.hp) + (s.hpFormula ? " (" + s.hpFormula + ")" : "") });
  if (s.speed) out.push({ k: "Speed", v: s.speed });
  return out;
}
function propLines(sb) {
  const s = normalize(sb); const out = [];
  const add = (k, v) => { if (v) out.push({ k, v }); };
  add("Skills", s.skills); add("Resistances", s.resist); add("Vulnerabilities", s.vulnerable);
  const imm = [s.immune, s.condImmune].filter(Boolean).join("; "); add("Immunities", imm);
  add("Gear", s.gear); add("Senses", s.senses); add("Languages", s.languages);
  out.push({ k: "CR", v: s.cr + " (XP " + crXp(s.cr).toLocaleString("en-US") + "; PB " + signed(profBonus(s.cr)) + ")" });
  return out;
}

/** Plain text: used for search, the clipboard and the Kurator export. */
function statBlockText(sb) {
  const s = normalize(sb); const o = [];
  o.push(s.name || "Creature"); o.push(subtitle(s));
  o.push(lines(s).map((l) => l.k + " " + l.v).join(" | "));
  o.push(ABILITIES.map((k) => { const a = abilityLine(s, k); return k.toUpperCase() + " " + a.score + " (" + signed(a.mod) + ", save " + signed(a.save) + ")"; }).join(" | "));
  for (const l of propLines(s)) o.push(l.k + " " + l.v);
  for (const [key, label] of GROUPS) {
    const list = s[key]; if (!list.length) continue;
    o.push(label); if (key === "legendary" && s.legendaryIntro) o.push(s.legendaryIntro);
    for (const e of list) o.push((e.name ? e.name + ". " : "") + e.text);
  }
  if (s.note) o.push(s.note);
  return o.join("\n");
}

/** Markdown form (also what "Copy as text" puts on the clipboard). */
function statBlockMarkdown(sb) {
  const s = normalize(sb); const o = [];
  o.push("## " + (s.name || "Creature")); o.push("*" + subtitle(s) + "*"); o.push("");
  for (const l of lines(s)) o.push("**" + l.k + "** " + l.v + "  ");
  o.push(""); o.push("| | Score | Mod | Save |"); o.push("|---|---|---|---|");
  for (const k of ABILITIES) { const a = abilityLine(s, k); o.push("| " + k.toUpperCase() + " | " + a.score + " | " + signed(a.mod) + " | " + signed(a.save) + " |"); }
  o.push(""); for (const l of propLines(s)) o.push("**" + l.k + "** " + l.v + "  ");
  for (const [key, label] of GROUPS) {
    const list = s[key]; if (!list.length) continue;
    o.push(""); o.push("### " + label); if (key === "legendary" && s.legendaryIntro) o.push(s.legendaryIntro + "\n");
    for (const e of list) o.push((e.name ? "***" + e.name + ".*** " : "") + e.text + "\n");
  }
  if (s.note) { o.push(""); o.push(s.note); }
  return o.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * A ready-made attack entry in the 2024 wording:
 * "Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage."
 * opts: { name, kind: "melee"|"ranged", ability: "str"|"dex"|…, dice: "1d6", type: "Slashing", reach: 5, range: "80/320" }
 */
function attackEntry(sb, opts = {}) {
  const s = normalize(sb); const ab = ABILITIES.includes(opts.ability) ? opts.ability : opts.kind === "ranged" ? "dex" : "str";
  const mod = abilityMod(s.abilities[ab]); const hit = mod + profBonus(s.cr);
  const dice = str(opts.dice || "1d6").replace(/\s+/g, ""); const avgBase = diceAvg(dice);
  const dmgMod = mod; const avg = avgBase == null ? null : Math.max(1, avgBase + dmgMod);
  const expr = dice + (dmgMod ? " " + (dmgMod > 0 ? "+" : "−") + " " + Math.abs(dmgMod) : "");
  const type = str(opts.type || "Slashing");
  const both = opts.kind === "both"; // thrown weapons: "Melee or Ranged Attack Roll: +4, reach 5 ft. or range 20/60 ft."
  const range = both ? "reach " + (opts.reach || 5) + " ft. or range " + (opts.range || "20/60") + " ft." : opts.kind === "ranged" ? "range " + (opts.range || "80/320") + " ft." : "reach " + (opts.reach || 5) + " ft.";
  const roll = (both ? "Melee or Ranged" : opts.kind === "ranged" ? "Ranged" : "Melee") + " Attack Roll: " + signed(hit) + ", " + range;
  const name = str(opts.name) || (opts.kind === "ranged" ? "Ranged Attack" : "Melee Attack");
  return entry(name, roll + " Hit: " + (avg == null ? "" : avg + " (") + expr + (avg == null ? "" : ")") + " " + type + " damage.");
}

// ------------------------------------------------------------------------------------------------- Kurator format
// Kurator keeps a smaller stat block (npc.characterCard.statblock): traits / actions are one text each, no bonus actions,
// reactions, legendary actions, initiative or damage resistances. Those parts are folded into the two texts, so nothing is lost.
const entryLine = (e) => (e.name ? e.name + ". " : "") + e.text.replace(/\s*\n\s*/g, " ");
const SKILLS = { Acrobatics: "dex", "Animal Handling": "wis", Arcana: "int", Athletics: "str", Deception: "cha", History: "int", Insight: "wis", Intimidation: "cha", Investigation: "int", Medicine: "wis", Nature: "int", Perception: "wis", Performance: "cha", Persuasion: "cha", Religion: "int", "Sleight of Hand": "dex", Stealth: "dex", Survival: "wis" };
const SKILL_BY_FOLD = Object.fromEntries(Object.keys(SKILLS).map((k) => [k.toLowerCase(), k]));

/**
 * Skills text ("Perception +4, Stealth +6") -> Kurator's structure: skills { Name: 1 (proficient) | 2 (expertise) } and skillOverrides { Name: final bonus }.
 * Kurator calculates a bonus from ability + proficiency (CR table); a listed bonus that matches that is sent as 1 / 2, any other one as an override.
 * Entries that are not a known skill with a bonus are returned in `rest` (they stay in the traits text).
 */
function skillsToKurator(text, abilities, cr) {
  const skills = {}, skillOverrides = {}, rest = []; const pb = profBonus(cr);
  for (const part of str(text).split(/\s*[,;]\s*/).filter(Boolean)) {
    const m = /^([A-Za-z' ]+?)\s*([+\u2212\-–]\s*\d+)$/.exec(part.trim()); const name = m && SKILL_BY_FOLD[m[1].trim().toLowerCase()];
    if (!name) { rest.push(part.trim()); continue; }
    const n = Number(m[2].replace(/[\u2212–\s]/g, (c) => (c === " " ? "" : "-"))); const mod = abilityMod((abilities || {})[SKILLS[name]]);
    if (n === mod + pb) skills[name] = 1; else if (n === mod + 2 * pb) skills[name] = 2; else if (n !== mod) skillOverrides[name] = n;
  }
  return { skills, skillOverrides, rest };
}
/** The other way: Kurator's skills / overrides -> text with bonuses ("Perception +4, Stealth +6"), in the order of the skill list. */
function skillsFromKurator(skills, overrides, abilities, cr) {
  const out = {}; const pb = profBonus(cr);
  for (const [n, lv] of Object.entries(skills && typeof skills === "object" ? skills : {})) { const name = SKILL_BY_FOLD[String(n).toLowerCase()]; if (name && (lv === 1 || lv === 2)) out[name] = abilityMod((abilities || {})[SKILLS[name]]) + lv * pb; }
  for (const [n, v] of Object.entries(overrides && typeof overrides === "object" ? overrides : {})) { const name = SKILL_BY_FOLD[String(n).toLowerCase()]; if (name && v !== "" && v != null && Number.isFinite(Number(v))) out[name] = Number(v); }
  return Object.keys(SKILLS).filter((n) => n in out).map((n) => n + " " + (out[n] >= 0 ? "+" : "-") + Math.abs(out[n])).join(", ");
}

/** Our stat block -> Kurator's `characterCard.statblock` object. */
function toKurator(sb) {
  const s = normalize(sb);
  const traitLines = s.traits.map(entryLine);
  const prop = (label, v) => { if (v) traitLines.push(label + ": " + v); };
  const sk = skillsToKurator(s.skills, s.abilities, s.cr); if (sk.rest.length) prop("Skills", sk.rest.join(", "));
  prop("Damage Resistances", s.resist); prop("Damage Vulnerabilities", s.vulnerable); prop("Damage Immunities", s.immune); prop("Condition Immunities", s.condImmune);
  const actionLines = s.actions.map(entryLine);
  for (const [key, label] of [["bonusActions", "Bonus Actions"], ["reactions", "Reactions"], ["legendary", "Legendary Actions"]]) {
    if (!s[key].length) continue; actionLines.push(label + ":"); if (key === "legendary" && s.legendaryIntro) actionLines.push(s.legendaryIntro.replace(/\s*\n\s*/g, " ")); actionLines.push(...s[key].map(entryLine));
  }
  const saveProf = {}; for (const k of ABILITIES) saveProf[k] = s.saveProf.includes(k);
  return {
    size: s.size, creatureType: s.type + (s.tags ? " (" + s.tags.replace(/^\(|\)$/g, "") + ")" : ""), alignment: s.alignment,
    ac: s.ac, hp: s.hp, hpDice: s.hpFormula, speed: s.speed,
    abilities: { ...s.abilities }, saveProf, skills: sk.skills, skillOverrides: sk.skillOverrides,
    passivePerceptionOverride: null, passiveInsightOverride: null,
    senses: s.senses, languages: s.languages, cr: s.cr, gear: s.gear,
    traits: traitLines.join("\n"), actions: actionLines.join("\n"),
  };
}

/** Text of Kurator -> entries: one per line; "Club. Melee Attack Roll …" has the name "Club" (a short first sentence), anything else is a nameless entry. */
function entriesFromText(text) {
  return str(text).split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^([A-Z][^.:]{0,38}?)\.\s+(.+)$/.exec(l); return m ? entry(m[1], m[2]) : entry("", l.replace(/,\s*$/, ""));
  });
}

/** Kurator's statblock (or a whole npc entity with characterCard.statblock) -> our stat block. */
function fromKurator(raw) {
  const npc = raw && raw.characterCard ? raw : null; const k = npc ? npc.characterCard.statblock : raw; if (!k || typeof k !== "object") return null;
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(str(k.creatureType));
  const sp = k.saveProf && typeof k.saveProf === "object" ? k.saveProf : {};
  return normalize({
    name: npc && npc.name ? npc.name : "", size: k.size, type: m ? m[1] : k.creatureType, tags: m ? m[2] : "", alignment: k.alignment,
    ac: k.ac, hp: k.hp, hpFormula: k.hpDice, speed: k.speed, abilities: k.abilities, saveProf: ABILITIES.filter((a) => sp[a]),
    skills: skillsFromKurator(k.skills, k.skillOverrides, k.abilities, normCr(k.cr)), senses: k.senses, languages: k.languages, cr: k.cr, gear: k.gear,
    traits: entriesFromText(k.traits), actions: entriesFromText(k.actions),
  });
}

/** All stat blocks of a document, in order, as normalized stat blocks. */
function findStatBlocks(doc) {
  const out = [];
  (function walk(n) { if (!n) return; if (n.type === "statBlock" && n.attrs && n.attrs.data) out.push(normalize(n.attrs.data)); for (const c of n.content || []) walk(c); })(doc);
  return out;
}
/** Short summary for the page index: the first stat block of a page, or null. */
function statSummary(doc) {
  const f = findStatBlocks(doc)[0]; return f ? { name: f.name, cr: f.cr, hp: f.hp, ac: f.ac } : null;
}

const NUM = (v) => { const t = String(v == null ? "" : v).trim().replace(",", "."); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
const propOf = (props, ...names) => { const want = names.map((n) => n.toLowerCase()); const p = (props || []).find((x) => want.includes(String(x.name).toLowerCase().trim())); return p ? p.value : undefined; };

/** Stat-like properties of a page (AC, HP, CR, Speed, Actions, Feats, + Attack, "D&D" = the base creature) -> a stat block draft, or null when the page has none. */
function fromProps(page) {
  const props = (page && page.props) || []; if (!props.length) return null;
  const ac = NUM(propOf(props, "AC")), hp = NUM(propOf(props, "HP")), cr = propOf(props, "CR");
  if (ac == null && hp == null && cr == null) return null;
  const base = propOf(props, "D&D"), actions = propOf(props, "Actions"), feats = propOf(props, "Feats"), speed = propOf(props, "Speed"), dmg = propOf(props, "Schaden", "Damage"), atk = NUM(propOf(props, "+ Attack", "+Attack"));
  const d = blank(); d.name = page.title || "Creature";
  if (ac != null) d.ac = ac; if (hp != null) d.hp = hp; if (cr != null) d.cr = cr;
  if (speed != null && speed !== "") d.speed = /\D/.test(String(speed)) ? String(speed) : speed + " ft.";
  const notes = [];
  if (base) notes.push("Based on: " + base);
  if (atk != null) notes.push("Attack bonus " + signed(atk) + (dmg ? ", damage " + dmg : ""));
  d.note = notes.join(". ");
  if (actions) d.actions = [entry("From the properties", str(actions))];
  if (feats) d.traits = [entry("Notes", str(feats))];
  return normalize(d);
}

/** Index summary of a page whose stats are only in its properties (imported bestiary pages): { name, cr, hp, ac, props: true } or null. */
function propsSummary(page) { const d = fromProps(page); return d ? { name: d.name, cr: d.cr, hp: d.hp, ac: d.ac, props: true } : null; }

module.exports = { propsSummary, toKurator, fromKurator, skillsToKurator, skillsFromKurator, SKILLS, entriesFromText, ABILITIES, ABILITY_NAMES, GROUPS, SIZES, TYPES, CR_TABLE, CR_LIST, normCr, crNumber, crXp, profBonus, abilityMod, abilityLine, initiativeOf, signed, diceAvg, villager, blank, normalize, subtitle, lines, propLines, statBlockText, statBlockMarkdown, attackEntry, findStatBlocks, statSummary, fromProps, entry };
