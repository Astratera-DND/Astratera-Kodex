/**
 * Age and lifespan helpers (shared by the page header, the resolve menu and tests).
 *   parseLifespan("Lebensdauer: 80–120 Jahre")  -> { min: 80, max: 120 }   ("bis zu 300", "up to 300", "250 Jahre" -> { max })
 *   parseAge("Alter: 35", "35 Jahre", "35")      -> 35
 *   ageStatus(age, range)                        -> "ok" | "young" | "old" | null
 *   lifespanOf(meta, getDoc)                     -> text of the Lifespan property or of the Age section of a Folk / Monster page
 */
const NUM = /\d{1,3}(?:[.,]\d{3})+(?!\d)|\d+/g;
const toNum = (s) => Number(String(s).replace(/[.,](?=\d{3}(?!\d))/g, ""));
const RANGE = /(\d{1,3}(?:[.,]\d{3})+(?!\d)|\d+)\s*(?:-|–|—|bis|to|und|and|~)\s*(\d{1,3}(?:[.,]\d{3})+(?!\d)|\d+)/i;

function parseLifespan(text) {
  const t = String(text || ""); if (!/\d/.test(t)) return null;
  const r = RANGE.exec(t);
  if (r) { const a = toNum(r[1]), b = toNum(r[2]); if (a <= b) return { min: a, max: b }; }
  const nums = (t.match(NUM) || []).map(toNum).filter((n) => n > 0); if (!nums.length) return null;
  return { max: Math.max(...nums) }; // "reaches adulthood at 100 and lives up to 750" -> the largest number is the upper end
}

/** The age as a number: "35", "Alter: 35", "35 Jahre", "ca. 35". null when there is no number. */
function parseAge(text) {
  const m = /(\d{1,3}(?:[.,]\d{3})+(?!\d)|\d+)/.exec(String(text || "")); return m ? toNum(m[1]) : null;
}

function ageStatus(age, range) {
  if (age == null || !range) return null;
  if (range.max != null && age > range.max) return "old";
  if (range.min != null && age < range.min) return "young";
  return "ok";
}

const KEYS = ["lifespan", "life span", "lifetime", "longevity", "lebensdauer", "lebenserwartung", "lebensspanne", "max age", "maximum age", "maximales alter", "höchstalter"];
/** The lifespan text of a Folk / Monster page: its Lifespan-like property (meta.props [{n, v}] or page.props [{name, value}]), else the text of its Age section. getDoc() -> ProseMirror JSON (only called when needed). */
function lifespanText(page, docTextOf) {
  const props = page.props || [];
  for (const p of props) { const n = String(p.n || p.name || "").trim().toLowerCase(); if (KEYS.includes(n)) { const v = p.v != null ? p.v : p.value; const s = Array.isArray(v) ? v.join(" ") : String(v == null ? "" : v); if (/\d/.test(s)) return s; } }
  if (page.doc && docTextOf) {
    for (const n of page.doc.content || []) if (n.type === "toggle" && n.attrs && n.attrs.role === "age") { const s = docTextOf({ type: "doc", content: (n.content || []).slice(1) }); if (/\d/.test(s)) return s; }
  }
  return "";
}

module.exports = { parseLifespan, parseAge, ageStatus, lifespanText, LIFESPAN_KEYS: KEYS };
