/**
 * Section roles. A "section" is a top-level toggle that carries a `role` (toggle.attrs.role), so the same content can be
 * found, folded, deep-linked (`astratera-lore://…?section=<role>`), hidden from players later and exported to Kurator.
 * Shared by the editor, the server (bulk detection) and the future Kurator export. CommonJS like schema.js.
 *
 * Roles and per-type templates can be extended in codex.json:
 *   "sectionRoles":     [{ "id": "clues", "name": "Clues", "icon": "🔎", "color": "blue", "aliases": ["hinweise", "indizien"] }]
 *   "sectionTemplates": { "npc": ["appearance", "personality", "dialog", "history", "secrets", "hooks"] }
 */

const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss");

// id, icon, notion colour, English name (this is also the title of a new section), aliases (any language, e.g. the German titles of imported pages;
// matched case- and accent-insensitively; a leading "=" means the whole title must match, otherwise "Historie Station" matches "historie" too)
const R = (id, icon, color, name, aliases, extra = {}) => ({ id, icon, color, name, aliases, ...extra });
const ROLES = [
  R("summary", "📝", "gray", "Summary", ["kurz", "kurzbeschreibung", "zusammenfassung", "summary", "überblick", "overview", "einleitung", "intro", "tldr"]),
  R("appearance", "👁", "purple", "Appearance", ["visuell", "visuelle beschreibung", "aussehen", "optik", "erscheinung", "erscheinungsbild", "visual", "visuals", "appearance", "emblem", "wappen"]),
  R("age", "⏳", "yellow", "Age", ["age", "=alter", "lebensdauer", "lebenserwartung", "lifespan", "life span"]),
  R("description", "📄", "gray", "Description", ["beschreibung", "berschreibung", "description", "details", "merkmale", "eigenschaften"]),
  R("personality", "🎭", "pink", "Personality", ["persönlichkeit", "charakter", "personality", "motivation", "verhalten"]),
  R("dialog", "💬", "blue", "Dialog", ["dialog", "dialoge", "dialogue", "dialogoptionen", "dialog options", "gespräch", "gespräche", "zitate", "quotes"]),
  R("history", "📜", "brown", "History", ["historie", "geschichte", "history", "hintergrund", "background", "lore", "entstehung", "vergangenheit", "herkunft", "origin"]),
  R("secrets", "🔒", "red", "Secrets", ["geheim", "geheimnis", "geheimnisse", "secret", "secrets", "geheimhaltung", "gm", "spielleiter", "nur sl"], { gm: true }),
  R("hooks", "🪝", "green", "Hooks", ["aufhänger", "hooks", "plot hooks", "quest", "quests", "abenteuer"]),
  R("goals", "🎯", "orange", "Goals", ["ziele", "ziel", "goals", "was wollen sie", "warum wollen sie das", "wie machen sie das", "bigger plan", "ideale", "sie glauben"]),
  R("structure", "🏛", "gray", "Structure", ["struktur", "aufteilung", "organisation", "hierarchie", "ränge"]),
  R("members", "👥", "blue", "People", ["npcs", "npc", "npc’s", "npc's", "personen", "mitglieder", "bewohner", "anwesend", "anwesende"]),
  R("places", "📍", "green", "Places", ["orte", "schauplätze", "locations", "sehenswürdigkeiten", "points of interest", "pois", "standorte"]),
  R("biology", "🧬", "green", "Biology", ["biologie", "biology", "anatomie", "ökologie", "lebensweise"]),
  R("culture", "🎎", "yellow", "Culture", ["kultur", "culture", "bräuche", "sitten", "religion", "glaube"]),
  R("names", "🏷", "gray", "Names", ["namen", "umgangssprachliche namen", "umgangsprachliche namen", "spitznamen", "namens ideen", "namensideen"]),
  R("rumours", "🗣", "yellow", "Rumours", ["gerüchte", "rumours", "rumors", "legenden", "legends", "volksglaube", "sagen"]),
  R("stats", "📊", "orange", "Stats", ["stats", "stat block", "statblock", "werte", "mechanik", "mechanics", "regeln", "feats", "actions", "reaktionen"]),
  R("dcchecks", ":d20:", "purple", "DC Checks", ["dc checks", "dc-checks", "dc check", "dc-check", "dcchecks", "proben", "fertigkeitsproben", "skill checks", "checks", "schwierigkeitsgrade"]),
  R("tactics", "⚔", "red", "Tactics", ["taktik", "tactics", "kampfverhalten", "combat"]),
  R("function", "⚙", "orange", "Function", ["funktion", "function", "verwendung", "wirkung", "effekt", "effects"]),
  R("inventory", "🎒", "brown", "Inventory", ["inventar", "inventory", "loot", "beute", "schatz", "ausrüstung", "waren", "sortiment"]),
  R("atmosphere", "🌫", "blue", "Atmosphere", ["atmosphäre", "stimmung", "atmosphere", "ambiente", "soundscape", "ambiance"]),
  R("relationships", "🤝", "pink", "Relationships", ["beziehungen", "relationships", "verbindungen", "verbündete", "feinde", "kontakte"]),
  R("outcomes", "🏁", "orange", "Outcomes", ["ausgang", "ausgänge", "ergebnis", "ergebnisse", "outcomes", "outcome", "resolution", "auflösung", "folgen", "konsequenzen"]),
  R("notes", "🗒", "gray", "Notes", ["notizen", "notes", "anmerkungen", "ideen", "todo", "session notes"]),
];

/** Sections a type starts with ("Add template"). Order = order on the page. */
const PLACE = ["description", "atmosphere", "history", "places", "members", "rumours", "secrets", "hooks"];
const TEMPLATES = {
  npc: ["appearance", "personality", "dialog", "history", "secrets", "hooks"],
  monster: ["appearance", "biology", "stats", "tactics", "rumours", "secrets"],
  faction: ["summary", "appearance", "goals", "structure", "history", "members", "secrets", "hooks"],
  folk: ["summary", "names", "appearance", "age", "biology", "culture", "history", "secrets"],
  item: ["description", "function", "history", "secrets"],
  artifact: ["description", "appearance", "function", "history", "secrets"],
  ship: ["description", "stats", "inventory", "history"],
  player: ["summary", "personality", "history", "notes"],
  material: ["description", "function"],
  encounter: [], // encounters and battles start empty on purpose; Settings › Sections can still give them a template
  battle: [],
  collection: [],
  location: PLACE, universe: PLACE, system: PLACE, planet: PLACE, region: PLACE, city: PLACE, district: PLACE, venue: PLACE,
};

/** Defaults + the user's own roles from codex.json (same id = override, new id = appended). */
function mergeRoles(custom) {
  const out = ROLES.map((r) => ({ ...r }));
  for (const c of Array.isArray(custom) ? custom : []) {
    if (!c || !c.id) continue; const i = out.findIndex((r) => r.id === c.id);
    const base = i >= 0 ? out[i] : { icon: "🏷", color: "gray", aliases: [] };
    const merged = { ...base, ...c, name: c.name || c.en || c.label || base.name || c.id, aliases: c.aliases || base.aliases };
    if (i >= 0) out[i] = merged; else out.push(merged);
  }
  return out;
}
const templateFor = (type, settings) => ((settings && settings.sectionTemplates && settings.sectionTemplates[type]) || TEMPLATES[type] || []).slice();

/** Normalised toggle title: lower case, no accents, no trailing ":" ";" "." "!" and no leading symbols. */
function normTitle(s) { return fold(s).replace(/^[^a-z0-9]+/, "").replace(/[\s:;.!?]+$/, "").replace(/\s+/g, " ").trim(); }

/** Which role does a toggle title name? Exact alias, or the title starts with an alias followed by a space or punctuation ("Historie Station", "Lebensdauer: 250 Jahre"). */
function roleOfTitle(title, roles = ROLES, { exact: onlyExact = false } = {}) {
  const t = normTitle(title); if (!t) return null;
  let best = null, bestLen = 0;
  for (const r of roles) for (const raw of r.aliases || []) {
    const exact = raw[0] === "="; const f = fold(exact ? raw.slice(1) : raw); if (t === f) return r.id;
    if (!exact && !onlyExact && t.startsWith(f) && /[\s:;,\-–(/]/.test(t[f.length] || "") && f.length > bestLen) { best = r.id; bestLen = f.length; }
  }
  return best;
}

function textOf(node) { if (!node) return ""; if (node.type === "text") return node.text || ""; return (node.content || []).map(textOf).join(""); }
const isSection = (n) => n && n.type === "toggle" && n.attrs && n.attrs.role;

/**
 * Give top-level toggles a role when their title names one. Only sets the `role` attribute – nothing else changes.
 * Mutates the document. Returns { found: [{ title, role }], unmatched: [title] }.
 */
function detectSections(doc, roles = ROLES) {
  const found = [], unmatched = [];
  for (const n of (doc && doc.content) || []) {
    if (n.type !== "toggle" || (n.attrs && n.attrs.role)) continue;
    const title = textOf((n.content || [])[0]).trim(); const role = roleOfTitle(title, roles);
    if (role) { n.attrs = { ...(n.attrs || {}), role }; found.push({ title, role }); } else unmatched.push(title);
  }
  return { found, unmatched };
}

/**
 * Is this section hidden from players? `attrs.hidden` is the explicit choice (true / false); without one the role decides (Secrets is GM-only).
 * `roles` is the merged role list.
 */
function isHidden(node, roles = ROLES) {
  const a = (node && node.attrs) || {}; if (a.hidden === true || a.hidden === false) return a.hidden;
  const r = roles.find((x) => x.id === a.role); return !!(r && r.gm);
}

/** The sections of a page for export: [{ role, title, hidden, content: [blocks] }] – top-level role toggles only, in page order. */
function extractSections(doc, roles = ROLES) {
  return ((doc && doc.content) || []).filter(isSection).map((n) => ({ role: n.attrs.role, title: textOf(n.content[0]).trim(), hidden: isHidden(n, roles), content: (n.content || []).slice(1) }));
}

/** A copy of the document without the sections that are hidden from players (the future player-safe export). Everything else is kept as it is. */
function playerSafe(doc, roles = ROLES) {
  const copy = JSON.parse(JSON.stringify(doc || { type: "doc", content: [] }));
  copy.content = (copy.content || []).filter((n) => !(isSection(n) && isHidden(n, roles)));
  return copy;
}

/**
 * Where does the section that starts at heading `i` end? `levels[k]` is the heading level of top-level block k, 0 for everything else.
 * The section runs up to (not including) the next heading of the same or a higher level; deeper headings stay inside it.
 */
function headingEnd(levels, i) {
  let j = i + 1; while (j < levels.length && !(levels[j] > 0 && levels[j] <= levels[i])) j++; return j;
}

/** One heading + the blocks below it as a section toggle (JSON). The heading level is kept as the toggle's level, so it still looks like a heading. */
function sectionFromHeading(heading, body, role) {
  const head = { type: "paragraph", ...((heading.content || []).length ? { content: heading.content } : {}) };
  return { type: "toggle", attrs: { open: true, level: (heading.attrs && heading.attrs.level) || 0, role }, content: [head, ...body] };
}

/**
 * Turn top-level headings (levels 1–3) whose title names a role into sections: the heading and everything below it up to the next heading of
 * the same or a higher level go into a toggle with that role. Mutates the document. Returns { found: [{ title, role }], unmatched: [title] }.
 * A heading inside a section that was just made stays a plain heading inside it.
 */
function convertHeadings(doc, roles = ROLES) {
  const found = [], unmatched = []; const src = (doc && doc.content) || []; const out = [];
  const levels = src.map((n) => (n.type === "heading" ? (n.attrs && n.attrs.level) || 1 : 0));
  for (let i = 0; i < src.length; i++) {
    const n = src[i]; if (levels[i] === 0) { out.push(n); continue; }
    const title = textOf(n).trim(); const role = roleOfTitle(title, roles);
    if (!role) { unmatched.push(title); out.push(n); continue; }
    const end = headingEnd(levels, i); out.push(sectionFromHeading(n, src.slice(i + 1, end), role)); found.push({ title, role }); i = end - 1;
  }
  if (found.length) doc.content = out;
  return { found, unmatched };
}

module.exports = { ROLES, TEMPLATES, mergeRoles, templateFor, normTitle, roleOfTitle, detectSections, convertHeadings, headingEnd, sectionFromHeading, extractSections, playerSafe, isHidden, isSection, textOf };
