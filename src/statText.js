/**
 * Stat block from text: reads what D&D Beyond (2014 and 2024 layout, copied from the page – also with Markdown links), a printed book or Kodex's own
 * "Copy as text" / "Copy as Markdown" gives you, and makes a stat block (src/statblock.js) of it. Pure: no DOM, no files. CommonJS like statblock.js.
 *
 *   parseStatText(text, { name }) -> { sb, ok, found, warnings }
 *       ok       = enough was recognised to trust it (AC, HP and the six ability scores, plus CR or a size/type line)
 *       found    = which parts were recognised, e.g. { name, subtitle, ac, hp, speed, abilities: 6, cr, saves, traits: 1 … }
 *       warnings = things that were guessed or kept as text ("Saving throw bonus WIS +5 does not match …")
 *   looksLikeStatBlock(text) -> boolean   (cheap check for the paste handler / Resolve menu)
 *   convertStatsDoc(doc, { title }) -> { doc, items }   old "Stats" sections made of text -> sections holding a stat block
 */
const SB = require("./statblock");

const ABS = ["str", "dex", "con", "int", "wis", "cha"];
const SIZE_RE = /^(tiny|small|medium|large|huge|gargantuan)\b/i;
const MINUS = /[−–]/g;

/** Text clean-up: Markdown links / emphasis / headings off, real minus signs → "-", one trimmed line per row. */
function clean(text) {
  let t = String(text == null ? "" : text).replace(/\r/g, "").replace(/ /g, " ").replace(/\t/g, " ");
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, "$1"); // images off, links → their text
  t = t.replace(/\*\*\*|\*\*|__/g, "").replace(/(^|[\s(])[*_]+(?=\S)/g, "$1").replace(/(\S)[*_]+(?=$|[\s).,;:])/g, "$1");
  t = t.replace(/^[ ]*#{1,6}[ ]*/gm, "").replace(/^[ ]*>[ ]?/gm, "").replace(/^[ ]*[-•·][ ]+/gm, "");
  t = t.replace(/^\|?\s*[-:| ]{3,}\s*\|?$/gm, ""); // Markdown table rules
  t = t.replace(/\|/g, "\n").replace(/<\/?(?:p|br|b|i|em|strong)[^>]*>/gi, " ");
  t = t.replace(MINUS, "-");
  let lines = t.split("\n").map((l) => l.replace(/[ ]+/g, " ").trim()).filter((l) => l && !/^(Score|Mod|Save|Score Mod Save)$/i.test(l));
  // everything on one line (copied from a web page without line breaks): break before the known labels
  if (lines.length < 6 && lines.join(" ").length > 120) {
    const one = lines.join(" ").replace(/\s+(?=(?:Armor Class|Hit Points|Speed|Initiative|STR|DEX|CON|INT|WIS|CHA|Saving Throws|Skills|Damage (?:Vulnerabilities|Resistances|Immunities)|Condition Immunities|Senses|Languages|Challenge|Proficiency Bonus|Traits|Actions|Bonus Actions|Reactions|Legendary Actions)\b)/g, "\n");
    lines = one.split("\n").map((l) => l.trim()).filter(Boolean);
  }
  return lines;
}

const SECTION_RE = /^(traits|actions|bonus actions|reactions|legendary actions|lair actions|mythic actions|villain actions|regional effects)$/i;
const GROUP_KEY = { traits: "traits", actions: "actions", "bonus actions": "bonusActions", reactions: "reactions", "legendary actions": "legendary" };
const LABEL_RE = /^(Armor Class|AC|Hit Points|HP|Speed|Initiative|Saving Throws|Saves|Skills|Damage Vulnerabilities|Damage Resistances|Damage Immunities|Condition Immunities|Vulnerabilities|Resistances|Immunities|Senses|Languages|Challenge|CR|Proficiency Bonus|PB|Gear)\b[ :]*(.*)$/i;
const ABIL_LINE = /^(STR|DEX|CON|INT|WIS|CHA)\b/i;
const NUMLINE = /^(?=.*\d)[\d+\-() ]+$/;
const SMALL_WORDS = new Set(["of", "the", "and", "in", "to", "a", "an", "or", "on", "at", "for", "with", "from", "by", "is", "as"]);

/** "Name. Rest…" – a trait / action starts like this (the name is a few Capitalised words, maybe with "(Recharge 5-6)" or "(3/Day)"). */
function entryStart(line) {
  const m = /^([A-Z0-9][^.!?:]{0,58}?)\.\s+(\S.*)$/.exec(line); if (!m) return null;
  const name = m[1].trim(); const words = name.replace(/\([^)]*\)/g, " ").split(/\s+/).filter(Boolean);
  if (words.length > 8) return null;
  if (!words.every((w) => /^[A-Z0-9(+]/.test(w) || SMALL_WORDS.has(w.toLowerCase()) || /^\d/.test(w))) return null;
  return { name, text: m[2] };
}
const entryOnly = (line) => { const m = /^([A-Z][A-Za-z' ’()\/\-+0-9]{0,50})\.$/.exec(line); return m && !/\s{2}/.test(line) && m[1].split(/\s+/).length <= 5 && /^[A-Z]/.test(m[1]) ? m[1].trim() : null; }; // "Multiattack." alone on a line

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ALIGN_WORDS = /\b(lawful|chaotic|neutral|good|evil|unaligned|any|alignment|typically)\b/gi;
const capAlign = (s) => cap(s.trim()).replace(ALIGN_WORDS, (w) => (/^(any|alignment|typically)$/i.test(w) ? w.toLowerCase() : cap(w.toLowerCase()))).replace(/^(any|typically)/, (w) => cap(w));
const signedInt = (s) => { const n = parseInt(String(s).replace(/\s/g, ""), 10); return Number.isFinite(n) ? n : null; };
const ABIL_BY_NAME = (w) => { const k = String(w).slice(0, 3).toLowerCase(); return ABS.includes(k) ? k : null; };

/** Read a stat block from text. Never throws. */
function parseStatText(text, { name = "" } = {}) {
  const lines = clean(text); const found = {}; const warnings = []; const note = []; const sb = {};
  let i = 0;

  // ---- name + "Medium Undead, Neutral Evil"
  const isSub = (l) => SIZE_RE.test(l) && /,|\b(aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead|swarm)/i.test(l);
  if (lines.length && !LABEL_RE.test(lines[0]) && !isSub(lines[0]) && !ABIL_LINE.test(lines[0])) { sb.name = lines[0].replace(/\s+\(.*?\)\s*$/, (m) => (/\b(MM|SRD|VGM|MPMM|XGE|Free Rules)\b/.test(m) ? "" : m)); found.name = true; i = 1; }
  else sb.name = name || "";
  while (i < lines.length && /^(?:\d+\/\d+\/\d+|source:|monster manual)/i.test(lines[i])) i++;
  if (i < lines.length && isSub(lines[i])) {
    const l = lines[i++]; found.subtitle = true;
    const m = /^(Tiny|Small|Medium|Large|Huge|Gargantuan)(?:\s+or\s+(Tiny|Small|Medium|Large|Huge|Gargantuan))?\s+(.*)$/i.exec(l);
    if (m) {
      sb.size = cap(m[1].toLowerCase()); if (m[2]) warnings.push("Size “" + m[1] + " or " + m[2] + "” – kept " + sb.size);
      const rest = m[3]; const cut = rest.indexOf(","); const typePart = (cut >= 0 ? rest.slice(0, cut) : rest).trim(); const align = cut >= 0 ? rest.slice(cut + 1).trim() : "";
      const tm = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(typePart); sb.type = cap((tm ? tm[1] : typePart).trim()); if (tm) sb.tags = tm[2].trim();
      if (align) sb.alignment = capAlign(align);
    }
  }

  // ---- labelled properties, the ability table, sections
  const abilBuf = []; let section = null; const groups = { traits: [], actions: [], bonusActions: [], reactions: [], legendary: [] }; let legIntro = ""; let afterCr = false; let cur = null; let lair = [];
  const saves = [];
  const addEntry = (key, e) => { cur = { key, e }; groups[key].push(e); };
  const prop = (label, val) => {
    const L = label.toLowerCase();
    if (L === "armor class" || L === "ac") {
      const m = /^(\d+)\s*(?:\(([^)]*)\))?(?:\s*(?:Initiative|Init)\s*([+\-]\d+)(?:\s*\((\d+)\))?)?/i.exec(val);
      if (m) { sb.ac = Number(m[1]); if (m[2]) sb.acNote = m[2].trim(); if (m[3]) sb.initiative = signedInt(m[3]); found.ac = true; } else { note.push(label + " " + val); }
      const im = /(?:Initiative|Init)\s*([+\-]\d+)/i.exec(val); if (im && sb.initiative == null) sb.initiative = signedInt(im[1]);
    } else if (L === "initiative") { const m = /^([+\-]?\d+)/.exec(val); if (m) sb.initiative = signedInt(m[1]); }
    else if (L === "hit points" || L === "hp") {
      const m = /^(\d+)\s*(?:\(([^)]*)\))?/.exec(val); if (m) { sb.hp = Number(m[1]); if (m[2]) sb.hpFormula = m[2].trim(); found.hp = true; } else note.push(label + " " + val);
    } else if (L === "speed") { sb.speed = val; found.speed = true; }
    else if (L === "saving throws" || L === "saves") { for (const part of val.split(/\s*,\s*/)) { const m = /^([A-Za-z]+)\s*([+\-]\s*\d+)$/.exec(part.trim()); const k = m && ABIL_BY_NAME(m[1]); if (k) saves.push({ k, bonus: signedInt(m[2]) }); } found.saves = saves.length; }
    else if (L === "skills") sb.skills = val;
    else if (L === "damage vulnerabilities" || L === "vulnerabilities") sb.vulnerable = val;
    else if (L === "damage resistances" || L === "resistances") sb.resist = val;
    else if (L === "damage immunities") sb.immune = val;
    else if (L === "condition immunities") sb.condImmune = val;
    else if (L === "immunities") { const [d, c] = val.split(/\s*;\s*/); sb.immune = d || ""; if (c) sb.condImmune = c; } // 2024: "Poison; Poisoned"
    else if (L === "senses") sb.senses = val;
    else if (L === "languages") sb.languages = /^[—\-–]+$/.test(val) ? "" : val;
    else if (L === "gear") sb.gear = val;
    else if (L === "challenge" || L === "cr") { const m = /^(\d+\/\d+|\d+(?:\.\d+)?|—|-)/.exec(val); if (m) { sb.cr = SB.normCr(/^[—\-]$/.test(m[1]) ? "0" : m[1]); found.cr = true; } afterCr = true; }
    else if (L === "proficiency bonus" || L === "pb") { /* derived from the CR */ }
  };

  for (; i < lines.length; i++) {
    const l = lines[i];
    const sec = SECTION_RE.exec(l);
    if (sec) { const k = sec[1].toLowerCase(); section = GROUP_KEY[k] || (/lair|regional|mythic|villain/.test(k) ? "lair:" + cap(k) : null); cur = null; if (section && section.startsWith("lair:")) lair.push(section.slice(5)); afterCr = true; continue; }
    if (!section) {
      const lm = LABEL_RE.exec(l);
      if (lm) {
        // "Speed 30 ft." etc. A line like "Armor Class 8" / "AC 15 Initiative +2 (12)" / "Hit Points 22 (3d8 + 9)"
        if (!afterCr || /^(armor class|ac|hit points|hp|speed|initiative|saving throws|saves|skills|damage|condition|vulnerabilities|resistances|immunities|senses|languages|challenge|cr|proficiency|pb|gear)/i.test(lm[1])) { prop(lm[1], lm[2].trim()); if (/^(challenge|cr)$/i.test(lm[1])) afterCr = true; continue; }
      }
      if (ABIL_LINE.test(l) || (abilBuf.length && NUMLINE.test(l) && abilBuf.length < 40)) { abilBuf.push(l); continue; }
      if (afterCr) section = "traits"; // 2014 books: the traits follow the challenge line without a heading
      else { note.push(l); continue; }
    }
    if (section && section.startsWith("lair:")) { lair.push(l); continue; }
    // ---- entries
    const key = section; const es = entryStart(l); const alone = !es && entryOnly(l);
    if (key === "legendary" && !groups.legendary.length && !es && !alone && !legIntro) { legIntro = l; continue; }
    if (key === "legendary" && !groups.legendary.length && !es && !alone && legIntro) { legIntro += " " + l; continue; }
    if (es) addEntry(key, { name: es.name, text: es.text });
    else if (alone) addEntry(key, { name: alone, text: "" });
    else if (cur && cur.key === key) cur.e.text += (cur.e.text ? "\n" : "") + l;
    else addEntry(key, { name: "", text: l });
  }

  // ---- abilities (from the buffered lines "STR 13 (+1) DEX 6 (-2)…" or "STR\n13\n+1\n+1")
  const blob = abilBuf.join(" ");
  const scores = {}; const mods = {}; const svs = {};
  const sep = /^(?:(?:STR|DEX|CON|INT|WIS|CHA)\s+){2,}\d/i.test(blob); // "STR DEX CON INT WIS CHA 13 (+1) 6 (-2) …" – labels first, values after
  if (sep) {
    const labs = [...blob.matchAll(/\b(STR|DEX|CON|INT|WIS|CHA)\b/gi)].map((x) => x[1].toLowerCase());
    const vals = [...blob.replace(/\b(STR|DEX|CON|INT|WIS|CHA)\b/gi, " ").matchAll(/(\d{1,2})((?:\s*\(?\s*[+\-]\d+\s*\)?){0,2})/g)];
    labs.forEach((k, ix) => { const v = vals[ix]; if (!v) return; scores[k] = Number(v[1]); const nums = [...v[2].matchAll(/[+\-]\d+/g)].map((x) => Number(x[0])); if (nums.length) mods[k] = nums[0]; if (nums.length > 1) svs[k] = nums[1]; });
  } else {
    const re = /\b(STR|DEX|CON|INT|WIS|CHA)\b\s*(\d{1,2})(?!\d)((?:\s*\(?\s*[+\-]\d+\s*\)?|\s*,?\s*save\s*[+\-]?\d+){0,2})/gi; let m;
    while ((m = re.exec(blob))) {
      const k = m[1].toLowerCase(); scores[k] = Number(m[2]); const nums = [...String(m[3] || "").matchAll(/[+\-]?\d+/g)].map((x) => Number(x[0]));
      const sv = /save\s*([+\-]?\d+)/i.exec(m[3] || ""); if (sv) { mods[k] = nums[0]; svs[k] = Number(sv[1]); } else { if (nums.length) mods[k] = nums[0]; if (nums.length > 1) svs[k] = nums[1]; }
    }
  }
  const abilities = {}; for (const k of ABS) if (scores[k] != null) abilities[k] = scores[k];
  found.abilities = Object.keys(abilities).length; sb.abilities = abilities;

  // ---- groups, CR, saves
  for (const [k, list] of Object.entries(groups)) if (list.length) { sb[k] = list.map((e) => ({ name: e.name, text: e.text.trim() })); found[k] = list.length; }
  if (legIntro) sb.legendaryIntro = legIntro;
  if (lair.length) { const parts = []; let head = ""; for (const x of lair) { if (/^(Lair Actions|Mythic Actions|Villain Actions|Regional Effects)$/i.test(x)) { head = x; parts.push(x); } else parts.push(x); } note.push(...parts); warnings.push("Lair / mythic / regional text was kept in the notes at the bottom of the card"); }
  const full = SB.normalize({ ...sb, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...abilities } }); const pb = SB.profBonus(full.cr);
  const prof = new Set();
  for (const k of ABS) {
    const mod = SB.abilityMod(full.abilities[k]); const listed = saves.find((s) => s.k === k); const table = svs[k];
    if (listed) { prof.add(k); if (listed.bonus !== mod + pb) warnings.push("Saving throw " + k.toUpperCase() + " " + (listed.bonus >= 0 ? "+" : "") + listed.bonus + " does not match proficiency (+" + (mod + pb) + ") – kept as proficient"); }
    else if (table != null && table !== mod) { prof.add(k); if (table !== mod + pb) warnings.push("Saving throw " + k.toUpperCase() + " " + (table >= 0 ? "+" : "") + table + " does not match proficiency (+" + (mod + pb) + ") – kept as proficient"); }
    if (mods[k] != null && mods[k] !== mod) warnings.push(k.toUpperCase() + " modifier " + mods[k] + " does not match score " + full.abilities[k]);
  }
  sb.saveProf = [...prof];
  if (sb.initiative != null && sb.initiative === SB.abilityMod(full.abilities.dex)) sb.initiative = null;
  if (note.length) sb.note = note.join("\n");
  if (!sb.name && name) sb.name = name;
  const out = SB.normalize({ ...sb, abilities: { ...full.abilities } });
  if (found.abilities && found.abilities < 6) warnings.push("Only " + found.abilities + " of 6 ability scores were found (missing ones are 10)");
  if (!found.cr) warnings.push("No challenge rating found (CR 0)");
  const ok = !!(found.ac && found.hp && found.abilities === 6 && (found.cr || found.subtitle));
  return { sb: out, ok, found, warnings };
}

/** Cheap check: does this text read like a stat block? (needs the AC and HP lines and most of the rest) */
function looksLikeStatBlock(text) {
  const t = String(text == null ? "" : text); if (t.length < 60 || t.length > 20000) return false;
  const lines = clean(t); if (lines.length < 5) return false;
  const has = (re) => lines.some((l) => re.test(l));
  const ac = has(/^(Armor Class|AC)\b\s*\d/i), hp = has(/^(Hit Points|HP)\b\s*\d/i);
  if (!(ac && hp)) return false;
  const r = parseStatText(t); return r.found.abilities >= 5 && !!(r.found.cr || r.found.subtitle || r.found.abilities === 6);
}

// ------------------------------------------------------------------------------------------------- old "Stats" sections
/** Plain text lines of a list of nodes (paragraphs, list items, table rows …). */
function textLines(nodes) {
  const out = [];
  const inline = (n) => { if (!n) return ""; if (n.type === "text") return n.text || ""; if (n.type === "hardBreak") return "\n"; if (n.type === "pageMention") return (n.attrs && n.attrs.label) || ""; return (n.content || []).map(inline).join(""); };
  const walk = (n) => {
    if (!n) return;
    if (n.type === "statBlock") return;
    if (n.type === "paragraph" || n.type === "heading") { for (const l of inline(n).split("\n")) if (l.trim()) out.push(l.trim()); return; }
    if (n.type === "tableRow") { const cells = (n.content || []).map((c) => (c.content || []).map(inline).join(" ").trim()).filter(Boolean); if (cells.length) out.push(cells.join(" ")); return; }
    for (const c of n.content || []) walk(c);
  };
  for (const n of nodes || []) walk(n);
  return out;
}
const hasBlock = (n) => { let f = false; const w = (x) => { if (!x || f) return; if (x.type === "statBlock") f = true; else (x.content || []).forEach(w); }; w(n); return f; };

/**
 * Old "Stats" sections (a toggle with role "stats" that holds text, no stat block) → the same section holding a stat block made of the text.
 * Mutates and returns { doc, items: [{ status: "converted" | "unreadable" | "has-block" | "empty", name, warnings, found }] }. `apply: false` only reports.
 */
function convertStatsDoc(doc, { title = "", apply = true } = {}) {
  const items = [];
  for (const sec of (doc && doc.content) || []) {
    if (sec.type !== "toggle" || !sec.attrs || sec.attrs.role !== "stats") continue;
    const body = (sec.content || []).slice(1);
    if (hasBlock(sec)) { items.push({ status: "has-block", warnings: [], found: {} }); continue; }
    const lines = textLines(body); if (!lines.length) { items.push({ status: "empty", warnings: [], found: {} }); continue; }
    const r = parseStatText(lines.join("\n"), { name: title });
    if (!r.ok) { items.push({ status: "unreadable", name: r.sb.name, warnings: r.warnings, found: r.found }); continue; }
    if (apply) sec.content = [sec.content[0], { type: "statBlock", attrs: { data: r.sb } }];
    items.push({ status: "converted", name: r.sb.name, warnings: r.warnings, found: r.found });
  }
  return { doc, items };
}

module.exports = { parseStatText, looksLikeStatBlock, convertStatsDoc, textLines, clean };
