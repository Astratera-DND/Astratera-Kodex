/**
 * Encounters: pure logic shared by the editor blocks, the index, the Kurator export and the tests. CommonJS, no DOM.
 *
 * - Battle encounter (page type "battle", block `battleBlock`): { v:1, party:{size,level}, creatures:[{ id, name, count, pageId, presetId, sb }] } – `sb` is a snapshot
 *   of the creature's stat block (so the battle stays complete when the source page changes or is gone). Battles never go to Kurator.
 * - Travel encounter (page type "encounter"): an ordinary page; the library is the list of these pages.
 * - Encounter collection (page type "collection", block `encounterSet`): { v:1, ids:[encounterPageId …] } – the order is the index; the die follows from the count.
 */
const SB = require("./statblock");

const DICE = [4, 6, 8, 10, 12, 20, 100];
const str = (v) => (v == null ? "" : String(v));
const int = (v, d, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/**
 * Which die rolls an index among `n` encounters? { n, die, kind: "none" | "exact" | "group" | "reroll", label, rows:[{ index, from, to }], note }
 *  exact  – the die has exactly n faces (4, 6, 8, 10, 12, 20, 100)
 *  group  – a bigger die splits evenly (2 → d4: 1–2 / 3–4; 3 → d6; 5 → d10 …)
 *  reroll – otherwise the smallest die that is large enough, and the result above n is rolled again (7 → d8, reroll 8)
 */
function diceFor(n) {
  n = Math.max(0, Math.floor(Number(n) || 0));
  if (n === 0) return { n, die: 0, kind: "none", label: "", rows: [], note: "No encounters yet" };
  if (n === 1) return { n, die: 0, kind: "none", label: "", rows: [{ index: 1, from: 1, to: 1 }], note: "A single encounter – no roll needed" };
  if (n > 100) return { n, die: 100, kind: "reroll", label: "d100", rows: Array.from({ length: n }, (_, i) => ({ index: i + 1, from: i + 1, to: i + 1 })), note: "More than 100 encounters: split the collection" };
  const exact = DICE.find((d) => d === n);
  if (exact) return { n, die: exact, kind: "exact", label: "d" + exact, rows: Array.from({ length: n }, (_, i) => ({ index: i + 1, from: i + 1, to: i + 1 })), note: "" };
  const grp = DICE.find((d) => d > n && d % n === 0);
  if (grp) { const size = grp / n; return { n, die: grp, kind: "group", label: "d" + grp, rows: Array.from({ length: n }, (_, i) => ({ index: i + 1, from: i * size + 1, to: (i + 1) * size })), note: "" }; }
  const die = DICE.find((d) => d > n);
  return { n, die, kind: "reroll", label: "d" + die, rows: Array.from({ length: n }, (_, i) => ({ index: i + 1, from: i + 1, to: i + 1 })), note: "Reroll " + (n + 1 === die ? die : (n + 1) + "–" + die) };
}
/** "3–4" or "5" */
const rangeText = (r) => (r.from === r.to ? String(r.from) : r.from + "–" + r.to);
/** The index a roll of the die lands on, or 0 when the roll must be repeated. */
function indexOfRoll(dice, roll) { const r = dice.rows.find((x) => roll >= x.from && roll <= x.to); return r ? r.index : 0; }
/** Roll the collection's die (rng = () => [0,1)); rerolls until a valid index. Returns { roll, index } or null without a die. */
function rollIndex(dice, rng = Math.random) {
  if (!dice.die) return dice.n === 1 ? { roll: 1, index: 1 } : null;
  for (let i = 0; i < 1000; i++) { const roll = 1 + Math.floor(rng() * dice.die); const index = indexOfRoll(dice, roll); if (index) return { roll, index }; }
  return { roll: 1, index: 1 };
}

// ------------------------------------------------------------------------------------------------- battles
// XP budget per character (approximation of the 2024 Dungeon Master's Guide: Low / Moderate / High), index = level - 1
const BUDGET = [[50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1100], [600, 1000, 1400], [750, 1300, 1700], [1000, 1700, 2100], [1300, 2000, 2600], [1600, 2300, 3100],
  [1900, 2900, 4100], [2200, 3700, 4700], [2600, 4200, 5400], [2900, 4900, 6200], [3300, 5400, 7800], [3800, 6100, 9800], [4500, 7200, 11700], [5000, 8700, 14200], [5500, 10700, 17200], [6400, 13200, 22000]];

function normCreature(c, i = 0) {
  c = c && typeof c === "object" ? c : {};
  const sb = c.sb ? SB.normalize(c.sb) : null;
  return { id: str(c.id) || "c" + Date.now().toString(36) + i, name: str(c.name) || (sb && sb.name) || "Creature", count: int(c.count, 1, 1, 99), pageId: c.pageId ? str(c.pageId) : null, presetId: c.presetId ? str(c.presetId) : null, sb };
}
function normBattle(raw) {
  const r = raw && typeof raw === "object" ? raw : {}; const p = r.party && typeof r.party === "object" ? r.party : {};
  const out = { v: 1, party: { size: int(p.size, 4, 1, 12), level: int(p.level, 3, 1, 20) }, creatures: (Array.isArray(r.creatures) ? r.creatures : []).map(normCreature) };
  const run = normRun(r.run); if (run) out.run = run;
  return out;
}

// ------------------------------------------------------------------------------------------------- run mode (initiative, HP, conditions)
/** The conditions of the 2024 rules, offered as quick chips (free text works too). */
const CONDITIONS = ["Blinded", "Charmed", "Deafened", "Frightened", "Grappled", "Incapacitated", "Invisible", "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious", "Concentrating", "Exhaustion"];
function normCombatant(c, i = 0) {
  c = c && typeof c === "object" ? c : {};
  const max = int(c.max, 0, 0, 100000);
  return { id: str(c.id) || "k" + i, name: str(c.name).trim().slice(0, 80) || "Combatant", side: c.side === "pc" ? "pc" : "foe", creatureId: c.creatureId ? str(c.creatureId) : null,
    init: int(c.init, 0, -20, 100), mod: int(c.mod, 0, -10, 30), hp: max ? Math.min(max, int(c.hp, max, 0, 100000)) : int(c.hp, 0, 0, 100000), max, temp: int(c.temp, 0, 0, 100000),
    ac: c.ac == null || c.ac === "" ? null : int(c.ac, 10, 0, 99), conditions: (Array.isArray(c.conditions) ? c.conditions : []).map((x) => str(x).trim().slice(0, 30)).filter(Boolean).filter((x, j, a) => a.indexOf(x) === j).slice(0, 12) };
}
/** The state of a running fight: `turn` is the index into `combatants` (kept sorted by initiative). null = not running. */
function normRun(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.combatants)) return null;
  const used = new Set(); const combatants = raw.combatants.map(normCombatant).map((c, i) => { while (used.has(c.id)) c.id += "_" + i; used.add(c.id); return c; });
  return { round: int(raw.round, 1, 1, 9999), turn: combatants.length ? int(raw.turn, 0, 0, combatants.length - 1) : 0, combatants };
}
/** Higher initiative first; ties go to the better modifier, then to the creatures listed first (stable). */
function sortRun(run) {
  const cur = run.combatants[run.turn] && run.combatants[run.turn].id;
  run.combatants = run.combatants.map((c, i) => ({ c, i })).sort((a, b) => b.c.init - a.c.init || b.c.mod - a.c.mod || a.i - b.i).map((x) => x.c);
  const at = run.combatants.findIndex((c) => c.id === cur); run.turn = at < 0 ? 0 : at; return run;
}
/** Starts a fight from the creatures of a battle: one combatant per creature (numbered when there are several), initiative = d20 + modifier. */
function startRun(raw, rng = Math.random) {
  const b = normBattle(raw); const combatants = []; let n = 0;
  for (const c of b.creatures) {
    const mod = c.sb ? SB.initiativeOf(c.sb) : 0; const hp = c.sb ? c.sb.hp : 0;
    for (let k = 1; k <= c.count; k++) combatants.push({ id: "k" + (++n), name: c.count > 1 ? c.name + " " + k : c.name, side: "foe", creatureId: c.id, init: 1 + Math.floor(rng() * 20) + mod, mod, hp, max: hp, temp: 0, ac: c.sb ? c.sb.ac : null, conditions: [] });
  }
  const run = sortRun(normRun({ round: 1, turn: 0, combatants })); run.turn = 0; return run; // the highest initiative starts
}
const nextId = (run) => { let n = run.combatants.length + 1; const ids = new Set(run.combatants.map((c) => c.id)); while (ids.has("k" + n)) n++; return "k" + n; };
/** Adds a combatant (a player character, a late arrival …) and keeps the order. */
function addCombatant(run, c) { const r = normRun(run); r.combatants.push(normCombatant({ ...c, id: nextId(r) })); return sortRun(r); }
function removeCombatant(run, id) {
  const r = normRun(run); const at = r.combatants.findIndex((c) => c.id === id); if (at < 0) return r;
  r.combatants.splice(at, 1); if (at < r.turn) r.turn--; r.turn = Math.max(0, Math.min(r.turn, r.combatants.length - 1)); return r;
}
/** Damage eats temporary HP first, healing stops at the maximum. Negative `n` heals. */
function applyHp(c, n) {
  c = normCombatant(c); n = Math.trunc(Number(n) || 0);
  if (n >= 0) { const soak = Math.min(c.temp, n); c.temp -= soak; c.hp = Math.max(0, c.hp - (n - soak)); } else c.hp = Math.min(c.max || c.hp - n, c.hp - n);
  return c;
}
const isDown = (c) => c.max > 0 && c.hp <= 0;
/** Moves to the next combatant that is still standing (down monsters are skipped, down player characters are not – they roll death saves). Wraps into the next round. */
function nextTurn(run) {
  const r = normRun(run); const n = r.combatants.length; if (!n) return r;
  for (let step = 1; step <= n; step++) {
    const at = r.turn + step; const i = at % n; const c = r.combatants[i]; if (c.side === "foe" && isDown(c) && step < n) continue;
    r.round += Math.floor(at / n); r.turn = i; return r;
  }
  return r;
}
function prevTurn(run) {
  const r = normRun(run); const n = r.combatants.length; if (!n) return r;
  for (let step = 1; step <= n; step++) {
    const at = r.turn - step; const i = ((at % n) + n) % n; const c = r.combatants[i]; if (c.side === "foe" && isDown(c) && step < n) continue;
    if (at < 0) r.round = Math.max(1, r.round - Math.ceil(-at / n)); r.turn = i; return r;
  }
  return r;
}
/** Summary line of a running fight for lists / search. */
function runLine(run) {
  const r = normRun(run); if (!r) return ""; const foes = r.combatants.filter((c) => c.side === "foe"); const up = foes.filter((c) => !isDown(c)).length;
  return "Round " + r.round + " · " + up + " of " + foes.length + " foes standing";
}
/** Totals of a battle: creatures, XP (sum of the CR's XP × count), the party's budget and the difficulty tier. */
function battleStats(raw) {
  const b = normBattle(raw); const [low, mod, high] = BUDGET[b.party.level - 1].map((x) => x * b.party.size);
  const rows = b.creatures.map((c) => { const cr = c.sb ? c.sb.cr : "0"; const xp = SB.crXp(cr); return { id: c.id, name: c.name, count: c.count, cr, xp, total: xp * c.count, ac: c.sb ? c.sb.ac : null, hp: c.sb ? c.sb.hp : null, init: c.sb ? SB.initiativeOf(c.sb) : null }; });
  const xp = rows.reduce((s, r) => s + r.total, 0); const n = rows.reduce((s, r) => s + r.count, 0);
  const tier = !rows.length ? "" : xp <= low ? "Low" : xp <= mod ? "Moderate" : xp <= high ? "High" : "Over budget";
  return { rows, creatures: n, xp, budget: { low, moderate: mod, high }, tier, party: b.party };
}
const battleLine = (s) => (s.creatures ? s.creatures + " creature" + (s.creatures === 1 ? "" : "s") + " · " + s.xp.toLocaleString("en-US") + " XP · " + s.tier : "No creatures yet");

// ------------------------------------------------------------------------------------------------- collections
/** A stop of a route: a place page (`pageId`, `text` = its title when it was picked) or just a typed name. */
function normStop(raw) {
  if (typeof raw === "string") raw = { text: raw }; const r = raw && typeof raw === "object" ? raw : {};
  const pageId = r.pageId ? str(r.pageId) : null; const text = str(r.text).trim().slice(0, 120);
  return pageId || text ? { pageId, text } : null;
}
/** The route of a collection: where the journey starts and ends, places in between and a note (distance, days …). */
function normRoute(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  return { from: normStop(r.from), to: normStop(r.to), via: (Array.isArray(r.via) ? r.via : []).map(normStop).filter(Boolean).slice(0, 12), note: str(r.note).trim().slice(0, 200) };
}
const routeEmpty = (r) => !r.from && !r.to && !r.via.length && !r.note;
/** "Karthy → Dura Harbour" (via places in between). `titleOf(id)` gives the live title of a picked place, else the saved text is used. */
function routeLine(raw, titleOf) {
  const r = normRoute(raw); const nm = (s) => (s ? ((s.pageId && titleOf && titleOf(s.pageId)) || s.text || "?") : "");
  const parts = [r.from, ...r.via, r.to].filter(Boolean).map(nm); return parts.length === 1 && !r.from && r.to ? "→ " + parts[0] : parts.length === 1 && r.from && !r.to ? parts[0] + " →" : parts.join(" → ");
}
/** Page ids of the places on a route, in order, each once. */
const routePlaceIds = (raw) => { const r = normRoute(raw); const out = []; for (const x of [r.from, ...r.via, r.to]) if (x && x.pageId && !out.includes(x.pageId)) out.push(x.pageId); return out; };
function normSet(raw) {
  const r = raw && typeof raw === "object" ? raw : {}; const seen = new Set(); const ids = [];
  for (const id of Array.isArray(r.ids) ? r.ids : []) { const s = str(id); if (s && !seen.has(s)) { seen.add(s); ids.push(s); } }
  const route = normRoute(r.route);
  return { v: 1, ids, ...(routeEmpty(route) ? {} : { route }) };
}

// ------------------------------------------------------------------------------------------------- default properties of encounters
/** The fields every travel encounter can carry (Environment …). `multi` = several values at once. Changeable in Settings › Encounters (codex.json `encounterFields`). */
const DEFAULT_FIELDS = [
  { name: "Environment", multi: true, options: ["Road", "Forest", "Plains", "Mountains", "Swamp", "Desert", "Coast", "Sea", "Underground", "Urban", "Wasteland", "Space"] },
  { name: "Danger", multi: false, options: ["Trivial", "Easy", "Moderate", "Hard", "Deadly"] },
  { name: "Time", multi: false, options: ["Any", "Day", "Night", "Dusk / Dawn"] },
];
const normFields = (raw) => {
  const out = []; for (const f of Array.isArray(raw) ? raw : []) {
    if (!f || !str(f.name).trim()) continue; const options = [...new Set((Array.isArray(f.options) ? f.options : []).map((o) => str(o).trim()).filter(Boolean))];
    if (!out.some((o) => o.name === str(f.name).trim())) out.push({ name: str(f.name).trim().slice(0, 40), multi: !!f.multi, options });
  } return out;
};
/** The fields in use: the user's list when there is one (even an empty one), else the defaults. */
const fieldsFor = (settings) => (settings && Array.isArray(settings.encounterFields) ? normFields(settings.encounterFields) : DEFAULT_FIELDS.map((f) => ({ ...f, options: [...f.options] })));
/** Lines "Environment*: Road, Forest" (a trailing * = several values) ⇄ fields. */
const fieldsText = (fields) => (fields || []).map((f) => `${f.name}${f.multi ? "*" : ""}: ${f.options.join(", ")}`).join("\n");
function parseFields(text) {
  const out = []; for (const line of String(text || "").split("\n")) {
    const m = /^\s*([^:]+?)\s*(\*?)\s*:\s*(.*)$/.exec(line); if (!m) continue;
    out.push({ name: m[1], multi: m[2] === "*", options: m[3].split(/[,;]/).map((x) => x.trim()).filter(Boolean) });
  } return normFields(out);
}
/** A property value as saved on a page ({ name, type, value }): the chosen options of a field, [] when none. */
const fieldValue = (page, name) => { const p = ((page && page.props) || []).find((x) => x.name === name); return !p || p.value == null || p.value === "" ? [] : Array.isArray(p.value) ? p.value.map(String) : [String(p.value)]; };
/** Page props with `name` set to `values` (an empty list removes it). Other props stay. */
function withField(props, field, values) {
  const rest = (props || []).filter((x) => x.name !== field.name); if (!values.length) return rest;
  return [...rest, { name: field.name, type: field.multi ? "multi_select" : "select", value: field.multi ? values : values[0] }];
}

// ------------------------------------------------------------------------------------------------- documents
const P = (text) => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });
const battleDoc = (data) => ({ type: "doc", content: [{ type: "battleBlock", attrs: { data: normBattle(data) } }, P("")] });
const setDoc = (data) => ({ type: "doc", content: [{ type: "encounterSet", attrs: { data: normSet(data) } }, P("")] });
/** Section toggles for a list of role ids: [{ role, title }] -> toggle nodes with an empty paragraph each. */
const sectionsDoc = (list) => ({ type: "doc", content: list.length ? list.map((s) => ({ type: "toggle", attrs: { open: true, level: 0, role: s.role }, content: [P(s.title), P("")] })) : [P("")] });

/** The first node of a type anywhere in a document. */
function findBlock(doc, type) { let f = null; (function walk(n) { if (!n || f) return; if (n.type === type) { f = n; return; } for (const c of n.content || []) walk(c); })(doc); return f; }
const battleOf = (doc) => { const n = findBlock(doc, "battleBlock"); return n ? normBattle(n.attrs && n.attrs.data) : null; };
const setOf = (doc) => { const n = findBlock(doc, "encounterSet"); return n ? normSet(n.attrs && n.attrs.data) : null; };
/** For the index: { creatures, xp, tier } of a battle page, or null. */
function battleSummary(doc) { const b = battleOf(doc); if (!b) return null; const s = battleStats(b); return { creatures: s.creatures, xp: s.xp, tier: s.tier }; }

module.exports = { CONDITIONS, normRun, normCombatant, sortRun, startRun, addCombatant, removeCombatant, applyHp, isDown, nextTurn, prevTurn, runLine, DEFAULT_FIELDS, normFields, fieldsFor, fieldsText, parseFields, fieldValue, withField, DICE, BUDGET, diceFor, rangeText, indexOfRoll, rollIndex, normCreature, normBattle, battleStats, battleLine, normSet, normRoute, routeLine, routePlaceIds, battleDoc, setDoc, sectionsDoc, findBlock, battleOf, setOf, battleSummary };
